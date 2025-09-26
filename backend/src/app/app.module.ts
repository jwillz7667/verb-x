import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from 'nestjs-throttler-storage-redis';
import Joi from 'joi';
import Redis from 'ioredis';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AgentsModule } from '../agents/agents.module.js';
import { WorkflowsModule } from '../workflows/workflow.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { DashboardModule } from '../dashboard/dashboard.module.js';
import { validationSchema } from '../config/validation.js';
import { HealthController } from './health.controller.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validationSchema,
      expandVariables: true
    }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
        const ttl = configService.get<number>('THROTTLE_TTL', 60);
        const limit = configService.get<number>('THROTTLE_LIMIT', 100);
        const redisUrl = configService.get<string>('REDIS_URL');

        const redis = redisUrl
          ? new Redis(redisUrl, {
              maxRetriesPerRequest: null,
              enableReadyCheck: false
            })
          : undefined;

        return {
          throttlers: [
            {
              name: 'global',
              limit,
              ttl
            }
          ],
          storage: redis ? new ThrottlerStorageRedisService(redis) : undefined
        };
      },
      inject: [ConfigService]
    }),
    PrismaModule,
    AuthModule,
    AgentsModule,
    WorkflowsModule,
    RealtimeModule,
    DashboardModule
  ],
  controllers: [HealthController],
  providers: []
})
export class AppModule {}
