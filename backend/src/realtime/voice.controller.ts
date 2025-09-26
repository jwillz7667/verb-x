import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Post,
  UnauthorizedException,
  UseGuards
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { EncryptionEnvelope, UserId } from '@project/shared/types';
import { decrypt } from '@project/shared/utils';
import { PrismaService } from '../prisma/prisma.service.js';
import { VoiceSessionRegistry } from './voice-session.registry.js';
import { UpsertTwilioConfigDto } from './dto/upsert-twilio-config.dto.js';

@Controller('dashboard/voice')
@UseGuards(ThrottlerGuard)
export class VoiceController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: VoiceSessionRegistry
  ) {}

  @Get('sessions')
  async listSessions(@Headers('x-user-id') userId?: string) {
    if (!userId) {
      throw new UnauthorizedException('User header missing');
    }

    const sessions = this.registry.listByUser(userId as UserId);
    return sessions.map((session) => ({
      id: session.sessionId,
      agentId: session.agentId,
      phoneNumber: session.twilioCredentials.phone,
      status: 'active' as const,
      createdAt: session.startedAt.toISOString(),
      callSid: session.callSid ?? null
    }));
  }

  @Get('twilio')
  async getTwilioConfig(@Headers('x-user-id') userId?: string) {
    if (!userId) {
      throw new UnauthorizedException('User header missing');
    }

    const config = await this.prisma.twilioConfig.findFirst({
      where: { userId },
      select: {
        id: true,
        sid: true,
        phone: true,
        updatedAt: true
      }
    });

    if (!config) {
      return { hasConfig: false };
    }

    return {
      hasConfig: true,
      sidHint: typeof config.sid === 'string' ? maskValue(config.sid) : null,
      phone: typeof config.phone === 'string' ? config.phone : null,
      updatedAt: config.updatedAt?.toISOString() ?? null
    };
  }

  @Post('twilio')
  async upsertTwilioConfig(
    @Headers('x-user-id') userId: string | undefined,
    @Body() dto: UpsertTwilioConfigDto
  ) {
    if (!userId) {
      throw new UnauthorizedException('User header missing');
    }

    const plaintext = await decrypt(dto.credentials as EncryptionEnvelope, dto.passphrase);

    let payload: { sid?: string; token?: string; phone?: string };
    try {
      payload = JSON.parse(plaintext);
    } catch (error) {
      throw new BadRequestException('Invalid credentials payload');
    }

    const { sid, token, phone } = payload;

    if (!sid || !token || !phone) {
      throw new BadRequestException('sid, token, and phone are required');
    }

    const existing = await this.prisma.twilioConfig.findFirst({ where: { userId } });
    if (existing) {
      await this.prisma.twilioConfig.update({
        where: { id: existing.id },
        data: { sid, token, phone }
      });
    } else {
      await this.prisma.twilioConfig.create({
        data: {
          userId,
          sid,
          token,
          phone
        }
      });
    }

    return { status: 'stored' };
  }
}

function maskValue(value: string): string {
  if (value.length <= 4) {
    return value;
  }
  const visible = value.slice(-4);
  return `${'*'.repeat(value.length - 4)}${visible}`;
}
