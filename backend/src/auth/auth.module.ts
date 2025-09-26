import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service.js';
import { AuthController } from './auth.controller.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { SupabaseService } from './supabase.service.js';
import { RedisModule } from '../redis/redis.module.js';

@Module({
  imports: [
    ConfigModule,
    PassportModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: async (configService: ConfigService) => ({
        privateKey: configService.get<string>('JWT_PRIVATE_KEY', ''),
        publicKey: configService.get<string>('JWT_PUBLIC_KEY', ''),
        signOptions: {
          algorithm: 'RS256',
          expiresIn: '15m'
        },
        verifyOptions: {
          algorithms: ['RS256']
        }
      })
    }),
    PrismaModule,
    RedisModule
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy, SupabaseService],
  exports: [AuthService]
})
export class AuthModule {}
