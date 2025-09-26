import { ConfigService } from '@nestjs/config';

export const resolvePublicUrl = (configService: ConfigService): URL => {
  const raw =
    configService.get<string>('BACKEND_PUBLIC_URL') ?? configService.get<string>('FRONTEND_URL');

  if (!raw) {
    throw new Error('BACKEND_PUBLIC_URL or FRONTEND_URL must be configured to support realtime voice');
  }

  return new URL(raw);
};

export const buildWebsocketUrl = (baseUrl: URL, sessionId: string, token: string): string => {
  const protocol = baseUrl.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${baseUrl.host}/ws/voice?sessionId=${sessionId}&token=${token}&direction=twilio`;
};

export const buildWebhookUrl = (baseUrl: URL, sessionId: string, token: string): string => {
  return `${baseUrl.origin}/twilio/inbound?sessionId=${sessionId}&token=${token}`;
};
