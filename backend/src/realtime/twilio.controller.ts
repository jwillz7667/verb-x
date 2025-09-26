import { Body, Controller, ForbiddenException, Header, Headers, Post, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import twilio from 'twilio';
import type { Request } from 'express';
import { VoiceSessionRegistry } from './voice-session.registry.js';
import { buildWebsocketUrl, resolvePublicUrl } from './realtime.helpers.js';

@Controller('twilio')
export class TwilioController {
  constructor(
    private readonly configService: ConfigService,
    private readonly registry: VoiceSessionRegistry
  ) {}

  @Post('inbound')
  @Header('Content-Type', 'text/xml')
  async inbound(
    @Body() body: Record<string, any>,
    @Headers('x-twilio-signature') signature: string | undefined,
    @Req() req: Request
  ): Promise<string> {
    const sessionId = this.extractQueryParam(req, 'sessionId');
    const token = this.extractQueryParam(req, 'token');

    if (!sessionId || !token) {
      throw new ForbiddenException('Missing session context');
    }

    const state = this.registry.findByToken(sessionId, token);
    if (!state) {
      throw new ForbiddenException('Unknown or expired session');
    }

    if (!signature) {
      throw new ForbiddenException('Missing Twilio signature');
    }

    const url = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
    const valid = twilio.validateRequest(state.twilioCredentials.token, signature, url, body ?? {});

    if (!valid) {
      throw new ForbiddenException('Invalid Twilio signature');
    }

    if (typeof body?.CallSid === 'string') {
      this.registry.update(sessionId, (current) => {
        if (!current.callSid) {
          current.callSid = body.CallSid;
        }
      });
    }

    const baseUrl = resolvePublicUrl(this.configService);
    const streamUrl = buildWebsocketUrl(baseUrl, sessionId, token);

    const response = new twilio.twiml.VoiceResponse();
    response.connect().stream({ url: streamUrl });

    return response.toString();
  }

  private extractQueryParam(req: Request, key: string): string | null {
    const value = req.query[key];
    if (typeof value === 'string') {
      return value;
    }

    if (Array.isArray(value) && value.length) {
      const candidate = value[0];
      return typeof candidate === 'string' ? candidate : null;
    }

    return null;
  }
}
