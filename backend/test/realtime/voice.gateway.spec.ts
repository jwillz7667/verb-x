import { EventEmitter } from 'node:events';
import type { Socket, Server } from 'socket.io';
import type { AgentId, UserId } from '@project/shared/types';
import { VoiceGateway } from '@/realtime/voice.gateway';
import { VoiceSessionRegistry } from '@/realtime/voice-session.registry';
import type { HydratedAgentConfig, AgentService } from '@/agents/agents.service';
import type { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import type { AuthService } from '@/auth/auth.service';
import type { PrismaService } from '@/prisma/prisma.service';

const twilioCallsCreate = jest.fn().mockResolvedValue({ sid: 'CA123' });
const twilioCallsUpdate = jest.fn().mockResolvedValue(undefined);

jest.mock('twilio', () => {
  const TwilioMock: any = jest.fn(() => ({
    calls: {
      create: twilioCallsCreate,
      update: twilioCallsUpdate
    }
  }));

  TwilioMock.validateRequest = jest.fn().mockReturnValue(true);

  TwilioMock.twiml = {
    VoiceResponse: class {
      #response: string[] = [];
      connect() {
        return {
          stream: ({ url }: { url: string }) => {
            this.#response.push(url);
          }
        };
      }
      toString() {
        return this.#response.join('|') || '<Response />';
      }
    }
  };

  return TwilioMock;
});

const realtimeConnect = jest.fn();
const realtimeSendAudio = jest.fn();
const realtimeInterrupt = jest.fn();
const realtimeApprove = jest.fn();
const realtimeReject = jest.fn();
const realtimeClose = jest.fn();

jest.mock('@openai/agents/realtime', () => {
  class RealtimeAgent {
    constructor(public readonly config: unknown) {}
  }

  class RealtimeSession extends EventEmitter {
    constructor(public readonly agent: unknown, public readonly options: unknown) {
      super();
    }

    connect = realtimeConnect;
    sendAudio = realtimeSendAudio;
    interrupt = realtimeInterrupt;
    approve = realtimeApprove;
    reject = realtimeReject;
    close = realtimeClose;
  }

  return {
    RealtimeAgent,
    RealtimeSession
  };
});

const createGateway = () => {
  const agentService = {
    getAgentConfig: jest.fn().mockResolvedValue({
      id: 'agent-1' as AgentId,
      userId: 'user-1' as UserId,
      name: 'Test Agent',
      instructions: 'Be helpful',
      tools: [],
      guardrails: [],
      handoffs: [],
      outputType: null
    } satisfies HydratedAgentConfig)
  } as unknown as AgentService;

  const authService = {
    validateAccessToken: jest.fn().mockResolvedValue(null)
  } as unknown as AuthService;

  const prisma = {
    twilioConfig: {
      findFirst: jest.fn().mockResolvedValue({ sid: 'AC123', token: 'secret', phone: '+15550001111' })
    }
  } as unknown as PrismaService;

  const configService = {
    get: jest.fn((key: string) => {
      if (key === 'BACKEND_PUBLIC_URL') {
        return 'https://api.example.com';
      }
      if (key === 'OPENAI_REALTIME_MODEL') {
        return 'gpt-test';
      }
      return undefined;
    })
  } as unknown as ConfigService;

  const registry = new VoiceSessionRegistry();
  const gateway = new VoiceGateway(
    agentService as never,
    authService as never,
    prisma as never,
    configService as never,
    registry
  );

  const roomEmitter = { emit: jest.fn() };
  Object.defineProperty(gateway, 'server', {
    value: {
      to: jest.fn(() => roomEmitter)
    } as unknown as Server
  });

  return { gateway, agentService, authService, prisma, configService, registry, roomEmitter };
};

const createSocket = (overrides: Partial<Socket> = {}): Socket => {
  return {
    id: 'socket-1',
    data: {},
    join: jest.fn(),
    handshake: {
      auth: {},
      query: {},
      headers: {}
    },
    conn: {
      transport: {
        socket: {
          bufferSize: 0
        }
      }
    },
    ...overrides
  } as unknown as Socket;
};

describe('VoiceGateway', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    realtimeConnect.mockResolvedValue(undefined);
  });

  it('starts a realtime voice session and triggers Twilio call creation', async () => {
    const { gateway, registry } = createGateway();
    const client = createSocket({
      data: {
        user: {
          id: 'user-1',
          email: 'user@example.com',
          role: 'USER',
          apiKey: 'sk-test' as Prisma.JsonValue
        }
      }
    });

    const result = await gateway.startSession(client, {
      agentId: 'agent-1' as AgentId,
      phone: '+15550005555'
    });

    expect(result.sessionId).toBeDefined();
    const state = registry.get(result.sessionId);
    expect(state).toBeDefined();
    expect(twilioCallsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '+15550005555',
        from: '+15550001111'
      })
    );
    expect(client.join).toHaveBeenCalledWith(result.sessionId);
    expect(realtimeConnect).toHaveBeenCalledWith('sk-test');
  });

  it('forwards binary audio into realtime session', async () => {
    const { gateway, registry } = createGateway();
    const client = createSocket({
      data: {
        user: {
          id: 'user-1',
          email: 'user@example.com',
          role: 'USER',
          apiKey: 'sk-test'
        }
      }
    });

    const { sessionId } = await gateway.startSession(client, {
      agentId: 'agent-1' as AgentId,
      phone: '+15550005555'
    });

    const chunk = Buffer.from([1, 2, 3, 4]);
    await gateway.ingestAudio(client, chunk);

    expect(realtimeSendAudio).toHaveBeenCalledTimes(1);
    const state = registry.get(sessionId);
    expect(state?.realtimeSession).toBeDefined();
  });

  it('approves pending tool calls when approval message received', async () => {
    const { gateway, registry } = createGateway();
    const client = createSocket({
      data: {
        user: {
          id: 'user-1',
          email: 'user@example.com',
          role: 'USER',
          apiKey: 'sk-test'
        }
      }
    });

    const { sessionId } = await gateway.startSession(client, {
      agentId: 'agent-1' as AgentId,
      phone: '+15550005555'
    });

    const state = registry.get(sessionId);
    const approvalItem = {
      rawItem: { id: 'tool-approval-1' }
    } as unknown as import('@openai/agents').RunToolApprovalItem;

    state?.approvals.set('tool-approval-1', approvalItem);

    await gateway.handleApproval(client, {
      approvalId: 'tool-approval-1',
      approved: true
    });

    expect(realtimeApprove).toHaveBeenCalledWith(approvalItem, { alwaysApprove: false });
    expect(state?.approvals.size).toBe(0);
  });
});
