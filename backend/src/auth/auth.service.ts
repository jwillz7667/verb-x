import { Injectable, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service.js';
import { SupabaseService } from './supabase.service.js';
import { REDIS_CLIENT } from '../redis/redis.module.js';
import type Redis from 'ioredis';
import { Inject } from '@nestjs/common';
import { LoginDto } from './dto/login.dto.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { v4 as uuidv4 } from 'uuid';
import type { User } from '@prisma/client';

interface TokenPayload {
  sub: string;
  role: string;
  jti: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly supabaseService: SupabaseService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis
  ) {}

  async login(dto: LoginDto) {
    const supabase = this.supabaseService.getClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: dto.email,
      password: dto.password
    });

    if (error || !data.user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const user = await this.prisma.user.upsert({
      where: { id: data.user.id },
      update: { email: dto.email },
      create: {
        id: data.user.id,
        email: dto.email,
        role: 'USER'
      }
    });

    return this.issueTokens(user.id, user.role);
  }

  async register(dto: LoginDto) {
    const supabase = this.supabaseService.getClient();
    const { data, error } = await supabase.auth.signUp({
      email: dto.email,
      password: dto.password
    });

    if (error || !data.user) {
      throw new BadRequestException(error?.message ?? 'Registration failed');
    }

    await this.prisma.user.create({
      data: {
        id: data.user.id,
        email: dto.email,
        role: 'USER'
      }
    });

    return this.issueTokens(data.user.id, 'USER');
  }

  async refresh(dto: RefreshTokenDto) {
    try {
      const decoded = await this.jwtService.verifyAsync<TokenPayload>(dto.refreshToken, {
        publicKey: this.configService.get<string>('JWT_PUBLIC_KEY')
      });

      const isRevoked = await this.redis.exists(`refresh:blacklist:${decoded.jti}`);
      if (isRevoked) {
        throw new UnauthorizedException('Token revoked');
      }

      await this.redis.set(`refresh:blacklist:${decoded.jti}`, '1', 'EX', 60 * 60 * 24 * 7);

      return this.issueTokens(decoded.sub, decoded.role);
    } catch (error) {
      throw new UnauthorizedException('Invalid refresh token');
    }
  }

  private async issueTokens(userId: string, role: string) {
    const jti = uuidv4();
    const accessToken = await this.jwtService.signAsync({ sub: userId, role, jti });
    const refreshToken = await this.jwtService.signAsync(
      { sub: userId, role, jti },
      {
        expiresIn: '7d'
      }
    );

    await this.redis.set(`refresh:session:${userId}`, refreshToken, 'EX', 60 * 60 * 24 * 7);

    return {
      accessToken,
      refreshToken
    };
  }

  async validateAccessToken(token: string | undefined): Promise<Pick<User, 'id' | 'email' | 'role' | 'apiKey'> | null> {
    if (!token) {
      return null;
    }

    try {
      const payload = await this.jwtService.verifyAsync<TokenPayload>(token, {
        publicKey: this.configService.get<string>('JWT_PUBLIC_KEY'),
        algorithms: ['RS256']
      });

      const isRevoked = await this.redis.exists(`refresh:blacklist:${payload.jti}`);
      if (isRevoked) {
        return null;
      }

      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          email: true,
          role: true,
          apiKey: true
        }
      });

      return user ?? null;
    } catch (error) {
      return null;
    }
  }
}
