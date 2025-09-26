import { BadRequestException, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer
} from '@nestjs/websockets';
import { Guardrail, type RunToolApprovalItem } from '@openai/agents';
import { RealtimeAgent, RealtimeSession } from '@openai/agents/realtime';
import { sandboxEval } from '@project/shared/utils';
import type { AgentId, UserId } from '@project/shared/types';
import type { GuardrailSchema } from '@project/shared/zod';
import { randomUUID } from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import type { Server, Socket } from 'socket.io';
import twilio from 'twilio';
import { AgentService } from '../agents/agents.service.js';
import type { HydratedAgentConfig } from '../agents/agents.service.js';
import { AuthService } from '../auth/auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '@prisma/client';
import { VoiceSessionRegistry, type VoiceSessionState } from './voice-session.registry.js';
import { buildWebhookUrl, buildWebsocketUrl, resolvePublicUrl } from './realtime.helpers.js';

interface StartSessionPayload {
  readonly agentId: AgentId;
  readonly phone: string;
}

interface ApprovalResponsePayload {
  readonly approvalId: string;
  readonly approved: boolean;
  readonly always?: boolean;
}

interface GuardrailExecutionContext {
  readonly agentId: AgentId;
  readonly userId: UserId;
  readonly sessionId: string;
}

interface GuardrailInvocationContext extends GuardrailExecutionContext {
  readonly payload: unknown;
}

interface GuardrailResult {
  success: boolean;
  message?: string;
  outputInfo?: unknown;
}

type GuardrailExecutor = (
  context: GuardrailInvocationContext
) => GuardrailResult | Promise<GuardrailResult>;

type GuardrailValidateArgs = {
  agentOutput?: unknown;
  output?: unknown;
  value?: unknown;
  [key: string]: unknown;
};

type AuthedUser = {
  id: string;
  email: string;
  role: string;
  apiKey: Prisma.JsonValue | null;
};

const guardrailSandbox = {
  fetch,
  console,
  Buffer
};

@WebSocketGateway({
  namespace: '/ws/voice',
  transports: ['websocket'],
  pingInterval: 5000,
  pingTimeout: 20000
})
export class VoiceGateway implements OnGatewayConnection<Socket>, OnGatewayDisconnect<Socket> {
  @WebSocketServer()
  private readonly server!: Server;

  private readonly logger = new Logger(VoiceGateway.name);
  private readonly maxBufferedBytes = 512 * 1024; // ~512KB per socket

  constructor(
    private readonly agentService: AgentService,
    private readonly authService: AuthService,
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly registry: VoiceSessionRegistry
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const sessionId = this.normaliseSessionId(client.handshake.query.sessionId);
    const bearer = this.extractAuthToken(client);

    if (bearer) {
      const user = await this.authService.validateAccessToken(bearer);
      if (!user) {
        client.disconnect(true);
        return;
      }

      client.data.user = user satisfies AuthedUser;

      if (sessionId && this.registry.has(sessionId)) {
        client.join(sessionId);
        client.data.sessionId = sessionId;
      }

      return;
    }

    if (!sessionId) {
      client.disconnect(true);
      return;
    }

    const sessionToken = this.extractSessionToken(client);
    const state = this.registry.findByToken(sessionId, sessionToken);

    if (!state) {
      client.disconnect(true);
      return;
    }

    client.join(sessionId);
    client.data.sessionId = sessionId;
    client.data.twilio = true;

    this.registry.update(sessionId, (current) => {
      current.twilioSocketId = client.id;
    });

    client.on('message', (payload: unknown) => this.handleTwilioMessage(client, payload));
  }

  async handleDisconnect(client: Socket): Promise<void> {
    const sessionId = client.data.sessionId as string | undefined;
    if (!sessionId) {
      return;
    }

    const state = this.registry.get(sessionId);
    if (!state) {
      return;
    }

    if (client.id === state.hostSocketId) {
      state.realtimeSession?.close();
      this.registry.delete(sessionId);

      this.server.to(sessionId).emit('session_ended');

      if (state.callSid) {
        const twilioClient = twilio(state.twilioCredentials.sid, state.twilioCredentials.token);
        try {
          await twilioClient.calls(state.callSid).update({ status: 'completed' });
        } catch (error) {
          this.logger.warn(`Failed to terminate Twilio call for session ${sessionId}: ${(error as Error).message}`);
        }
      }

      return;
    }

    if (client.data.twilio) {
      this.registry.update(sessionId, (current) => {
        if (current.twilioSocketId === client.id) {
          current.twilioSocketId = undefined;
        }
      });
    }
  }

  @SubscribeMessage('startSession')
  async startSession(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: StartSessionPayload
  ): Promise<{ sessionId: string; callSid?: string }>
  {
    const user = client.data.user as AuthedUser | undefined;
    if (!user) {
      throw new UnauthorizedException('Authentication required');
    }

    if (!payload?.agentId || !payload.phone) {
      throw new BadRequestException('agentId and phone are required');
    }

    const sessionId = uuidv4();
    client.join(sessionId);
    client.data.sessionId = sessionId;

    const guardrailContext: GuardrailExecutionContext = {
      agentId: payload.agentId,
      userId: user.id as UserId,
      sessionId
    };

    const agentConfig = await this.agentService.getAgentConfig(payload.agentId, user.id as UserId);
    const realtimeGuardrails = this.createRealtimeGuardrails(agentConfig.guardrails, guardrailContext);
    const realtimeAgent = this.createRealtimeAgent(agentConfig, realtimeGuardrails);

    const session = new RealtimeSession(realtimeAgent, {
      transport: 'websocket'
    });

    const apiKey = this.resolveUserApiKey(user.apiKey);
    if (!apiKey) {
      throw new BadRequestException('User does not have an OpenAI API key configured');
    }

    await session.connect(apiKey);

    const twilioConfig = await this.prisma.twilioConfig.findFirst({
      where: { userId: user.id },
      select: { sid: true, token: true, phone: true }
    });

    if (!twilioConfig || typeof twilioConfig.sid !== 'string' || typeof twilioConfig.token !== 'string' || typeof twilioConfig.phone !== 'string') {
      throw new BadRequestException('Twilio configuration is missing for this account');
    }

    const sessionToken = randomUUID();
    const baseUrl = resolvePublicUrl(this.configService);
    const webhookUrl = buildWebhookUrl(baseUrl, sessionId, sessionToken);

    const twilioClient = twilio(twilioConfig.sid, twilioConfig.token);
    const call = await twilioClient.calls.create({
      to: payload.phone,
      from: twilioConfig.phone,
      url: webhookUrl,
      method: 'POST'
    });

    const state: VoiceSessionState = {
      sessionId,
      userId: user.id as UserId,
      agentId: payload.agentId,
      hostSocketId: client.id,
      twilioToken: sessionToken,
      twilioCredentials: {
        sid: twilioConfig.sid,
        token: twilioConfig.token,
        phone: twilioConfig.phone
      },
      startedAt: new Date(),
      realtimeSession: session,
      approvals: new Map(),
      callSid: call?.sid ?? undefined
    };

    this.registry.set(state);

    this.attachSessionListeners(state);

    return { sessionId, callSid: state.callSid };
  }

  @SubscribeMessage('audio')
  async ingestAudio(@ConnectedSocket() client: Socket, @MessageBody() chunk: Buffer): Promise<void> {
    if (!Buffer.isBuffer(chunk)) {
      throw new BadRequestException('Audio payload must be a binary Buffer');
    }

    const state = this.getActiveSessionForClient(client);

    if (this.getBufferedAmount(client) > this.maxBufferedBytes) {
      this.logger.warn(`Dropping audio from ${client.id} due to backpressure`);
      return;
    }

    state.realtimeSession?.sendAudio(this.toArrayBuffer(chunk));
  }

  @SubscribeMessage('interrupt')
  async interrupt(@ConnectedSocket() client: Socket): Promise<void> {
    const state = this.getActiveSessionForClient(client);
    state.realtimeSession?.interrupt();
    this.server.to(state.sessionId).emit('paused');
  }

  @SubscribeMessage('approve_response')
  async handleApproval(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: ApprovalResponsePayload
  ): Promise<void> {
    if (!payload?.approvalId) {
      throw new BadRequestException('approvalId is required');
    }

    const state = this.getActiveSessionForClient(client);
    const approvalItem = state.approvals.get(payload.approvalId);

    if (!approvalItem) {
      throw new BadRequestException('Unknown approval item');
    }

    if (payload.approved) {
      await state.realtimeSession?.approve(approvalItem, {
        alwaysApprove: payload.always ?? false
      });
    } else {
      await state.realtimeSession?.reject(approvalItem, {
        alwaysReject: payload.always ?? false
      });
    }

    state.approvals.delete(payload.approvalId);
  }

  private attachSessionListeners(state: VoiceSessionState): void {
    const { realtimeSession, sessionId } = state;
    if (!realtimeSession) {
      return;
    }

    realtimeSession.on('audio', (event: unknown) => {
      const chunk = this.normaliseAudioFrame(event);
      if (!chunk) {
        return;
      }
      this.server.to(sessionId).emit('audio_chunk', chunk);
    });

    realtimeSession.on('interrupt', () => {
      this.server.to(sessionId).emit('paused');
    });

    realtimeSession.on('audio_interrupted', () => {
      this.server.to(sessionId).emit('paused');
    });

    realtimeSession.on('transcript', (event: Record<string, unknown>) => {
      const transcript = (event.transcript as string | undefined) ?? (event.text as string | undefined);
      if (!transcript) {
        return;
      }

      this.server.to(sessionId).emit('transcript_update', {
        transcript,
        itemId: (event.itemId as string | undefined) ?? (event.item_id as string | undefined)
      });
    });

    realtimeSession.on('transport_event', (event) => {
      if (event?.type === 'conversation.item.input_audio_transcription.completed') {
        this.server.to(sessionId).emit('transcript_update', {
          transcript: event.transcript,
          itemId: event.item_id
        });
      }
    });

    realtimeSession.on('tool_approval_requested', (event: unknown) => {
      const approval = this.extractToolApproval(event);
      if (!approval) {
        return;
      }

      const approvalId = this.registerApproval(state, approval.approvalItem);
      this.server.to(sessionId).emit('tool_approval_requested', {
        approvalId,
        type: approval.type ?? 'tool',
        toolName: approval.toolName,
        rawItem: approval.approvalItem.rawItem ?? approval.raw
      });
    });

    realtimeSession.on('error', (error) => {
      this.logger.error(`Realtime session error for ${sessionId}`, error);
      this.server.to(sessionId).emit('session_error', { message: 'Realtime session error' });
    });
  }

  private handleTwilioMessage(client: Socket, payload: unknown): void {
    const sessionId = client.data.sessionId as string | undefined;
    if (!sessionId) {
      return;
    }

    const state = this.registry.get(sessionId);
    if (!state?.realtimeSession) {
      return;
    }

    const raw = this.toJsonString(payload);
    if (!raw) {
      return;
    }

    try {
      const parsed = JSON.parse(raw) as { event?: string; media?: { payload?: string } };
      if (parsed.event === 'media' && parsed.media?.payload) {
        const buffer = Buffer.from(parsed.media.payload, 'base64');
        state.realtimeSession.sendAudio(this.toArrayBuffer(buffer));
      } else if (parsed.event === 'closed') {
        this.logger.debug(`Twilio stream closed for session ${sessionId}`);
      }
    } catch (error) {
      this.logger.debug(`Failed to process Twilio payload for ${sessionId}: ${(error as Error).message}`);
    }
  }

  private registerApproval(state: VoiceSessionState, approvalItem: RunToolApprovalItem): string {
    const candidate =
      (approvalItem.rawItem as { id?: string }).id ??
      (approvalItem.rawItem as { callId?: string }).callId ??
      uuidv4();

    state.approvals.set(candidate, approvalItem);
    return candidate;
  }

  private createRealtimeAgent(
    config: HydratedAgentConfig,
    guardrails: Guardrail[]
  ): RealtimeAgent {
    return new RealtimeAgent({
      name: config.name,
      instructions: config.instructions,
      model: config.model ?? undefined,
      tools: config.tools,
      guardrails,
      audioConfig: {
        voice: this.configService.get<string>('REALTIME_VOICE') ?? 'alloy',
        format: 'pcm16'
      }
    });
  }

  private createRealtimeGuardrails(
    guardrails: GuardrailSchema[],
    context: GuardrailExecutionContext
  ): Guardrail[] {
    return guardrails
      .filter((definition) => definition.type === 'output')
      .map((definition) => {
        const executor = sandboxEval<typeof guardrailSandbox, GuardrailExecutor>(
          definition.validateCode,
          guardrailSandbox
        );

        return new Guardrail({
          name: definition.name,
          type: 'output',
          validate: async (args: GuardrailValidateArgs) => {
            const payload = args.agentOutput ?? args.output ?? args.value ?? null;
            const result = await executor({ ...context, payload });
            return {
              success: result?.success ?? false,
              message: result?.message,
              outputInfo: result?.outputInfo
            };
          }
        });
      });
  }

  private normaliseAudioFrame(event: unknown): Buffer | null {
    if (!event) {
      return null;
    }

    if (Buffer.isBuffer(event)) {
      return event;
    }

    if (event instanceof ArrayBuffer) {
      return Buffer.from(new Uint8Array(event));
    }

    if (ArrayBuffer.isView(event)) {
      return Buffer.from(event.buffer);
    }

    if (typeof event !== 'object') {
      return null;
    }

    const record = event as Record<string, unknown>;
    const candidate =
      record.data ?? record.audio ?? record.pcm16 ?? record.frame ?? null;

    if (!candidate) {
      return null;
    }

    if (Buffer.isBuffer(candidate)) {
      return candidate;
    }

    if (candidate instanceof ArrayBuffer) {
      return Buffer.from(new Uint8Array(candidate));
    }

    if (ArrayBuffer.isView(candidate)) {
      return Buffer.from(candidate.buffer);
    }

    return null;
  }

  private extractToolApproval(
    event: unknown
  ): { approvalItem: RunToolApprovalItem; type?: string; toolName?: string; raw: unknown } | null {
    if (!event || typeof event !== 'object') {
      return null;
    }

    const record = event as Record<string, unknown>;
    const direct = record.approvalItem as RunToolApprovalItem | undefined;
    const nestedRequest =
      record.request && typeof record.request === 'object'
        ? (record.request as Record<string, unknown>).approvalItem
        : undefined;
    const nestedApprovalItem = nestedRequest as RunToolApprovalItem | undefined;
    const fallback = record.approval as RunToolApprovalItem | undefined;

    const approvalItem = direct ?? nestedApprovalItem ?? fallback;
    if (!approvalItem) {
      return null;
    }

    const rawItem = approvalItem.rawItem as
      | { tool?: { name?: string }; toolName?: string }
      | undefined;

    const rawTool =
      (record.tool as { name?: string } | undefined)?.name ??
      rawItem?.tool?.name ??
      rawItem?.toolName;

    return {
      approvalItem,
      type: record.type as string | undefined,
      toolName: rawTool,
      raw: event
    };
  }

  private getActiveSessionForClient(client: Socket): VoiceSessionState {
    const sessionId = client.data.sessionId as string | undefined;
    if (!sessionId) {
      throw new BadRequestException('Voice session not initialised');
    }

    const state = this.registry.get(sessionId);
    if (!state || !state.realtimeSession) {
      throw new BadRequestException('Voice session is not active');
    }

    return state;
  }

  private extractAuthToken(client: Socket): string | undefined {
    const fromAuth = client.handshake.auth?.token;
    if (typeof fromAuth === 'string' && fromAuth.length) {
      return fromAuth;
    }

    const header = client.handshake.headers['authorization'];
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      return header.slice('Bearer '.length);
    }

    return undefined;
  }

  private extractSessionToken(client: Socket): string | undefined {
    const token = client.handshake.query.token;
    if (typeof token === 'string') {
      return token;
    }

    if (Array.isArray(token)) {
      return token[0];
    }

    return undefined;
  }

  private normaliseSessionId(candidate: unknown): string | undefined {
    if (typeof candidate === 'string' && candidate.length > 0) {
      return candidate;
    }

    if (Array.isArray(candidate) && candidate.length) {
      const value = candidate[0];
      return typeof value === 'string' ? value : undefined;
    }

    return undefined;
  }

  private resolveUserApiKey(value: Prisma.JsonValue | string | null): string | null {
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }

    return null;
  }

  private getBufferedAmount(socket: Socket): number {
    const transport = (socket.conn as unknown as { transport?: { socket?: { bufferSize?: number; bufferedAmount?: number } } }).transport;
    const underlying = transport?.socket;

    if (!underlying) {
      return 0;
    }

    return underlying.bufferSize ?? underlying.bufferedAmount ?? 0;
  }

  private toArrayBuffer(buffer: Buffer): ArrayBuffer {
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  }

  private toJsonString(payload: unknown): string | null {
    if (typeof payload === 'string') {
      return payload;
    }

    if (payload instanceof Buffer) {
      return payload.toString('utf8');
    }

    if (typeof payload === 'object' && payload !== null && 'toString' in payload) {
      try {
        return (payload as { toString: () => string }).toString();
      } catch (error) {
        this.logger.debug(`Failed to serialise payload: ${(error as Error).message}`);
      }
    }

    return null;
  }
}
