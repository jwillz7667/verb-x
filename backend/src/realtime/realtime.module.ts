import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { VoiceGateway } from './voice.gateway.js';
import { TwilioController } from './twilio.controller.js';
import { VoiceController } from './voice.controller.js';
import { VoiceSessionRegistry } from './voice-session.registry.js';

@Module({
  imports: [AgentsModule, AuthModule],
  providers: [VoiceGateway, VoiceSessionRegistry],
  controllers: [TwilioController, VoiceController]
})
export class RealtimeModule {}
