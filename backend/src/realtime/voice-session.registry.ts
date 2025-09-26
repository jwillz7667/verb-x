import { Injectable } from '@nestjs/common';
import type { AgentId, UserId } from '@project/shared/types';
import type { RunToolApprovalItem } from '@openai/agents';
import type { RealtimeSession } from '@openai/agents/realtime';

export interface TwilioCredentials {
  readonly sid: string;
  readonly token: string;
  readonly phone: string;
}

export interface VoiceSessionState {
  readonly sessionId: string;
  readonly userId: UserId;
  readonly agentId: AgentId;
  readonly hostSocketId: string;
  readonly twilioToken: string;
  readonly twilioCredentials: TwilioCredentials;
  readonly startedAt: Date;
  realtimeSession?: RealtimeSession;
  approvals: Map<string, RunToolApprovalItem>;
  callSid?: string;
  twilioSocketId?: string;
}

@Injectable()
export class VoiceSessionRegistry {
  private readonly sessions = new Map<string, VoiceSessionState>();

  set(session: VoiceSessionState): void {
    this.sessions.set(session.sessionId, session);
  }

  get(sessionId: string): VoiceSessionState | undefined {
    return this.sessions.get(sessionId);
  }

  has(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  listByUser(userId: UserId): VoiceSessionState[] {
    return Array.from(this.sessions.values()).filter((state) => state.userId === userId);
  }

  delete(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  update(sessionId: string, updater: (state: VoiceSessionState) => void): void {
    const state = this.sessions.get(sessionId);
    if (!state) {
      return;
    }

    updater(state);
  }

  findByToken(sessionId: string, token: string | undefined): VoiceSessionState | null {
    if (!token) {
      return null;
    }

    const state = this.sessions.get(sessionId);
    if (!state) {
      return null;
    }

    return state.twilioToken === token ? state : null;
  }
}
