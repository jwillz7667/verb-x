import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

export const REDIS_CLIENT = Symbol('REDIS_CLIENT');

@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const url = configService.get<string>('REDIS_URL');
        if (!url) {
          throw new Error('REDIS_URL must be defined');
        }

        return new Redis(url, {
          maxRetriesPerRequest: null,
          enableReadyCheck: false
        });
      }
    }
  ],
  exports: [REDIS_CLIENT]
})
export class RedisModule {}
