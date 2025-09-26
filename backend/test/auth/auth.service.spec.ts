import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { AuthService } from '../../src/auth/auth.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { SupabaseService } from '../../src/auth/supabase.service';
import { REDIS_CLIENT } from '../../src/redis/redis.module';
import { LoginDto } from '../../src/auth/dto/login.dto';
import fc from 'fast-check';

type SupabaseAuthResponse = {
  data: { user: { id: string } | null };
  error: Error | null;
};

type SupabaseClientMock = {
  auth: {
    signInWithPassword: jest.Mock<Promise<SupabaseAuthResponse>, [unknown?]>;
    signUp: jest.Mock<Promise<SupabaseAuthResponse>, [unknown?]>;
  };
};

const mockJwtService = () => ({
  signAsync: jest.fn(async () => 'token'),
  verifyAsync: jest.fn(async () => ({ sub: 'user', role: 'USER', jti: 'id' }))
});

const mockPrismaService = () => ({
  user: {
    upsert: jest.fn(async () => ({ id: 'user', role: 'USER' })),
    create: jest.fn(async () => ({ id: 'user', role: 'USER' })),
    findUnique: jest.fn(async () => ({ id: 'user', role: 'USER' }))
  }
});

const createSupabaseAuth = () => ({
  signInWithPassword: jest.fn(async () => ({ data: { user: { id: 'user' } }, error: null })),
  signUp: jest.fn(async () => ({ data: { user: { id: 'user' } }, error: null }))
});

const mockSupabaseService = () => ({
  getClient: jest.fn(() => ({ auth: createSupabaseAuth() } as SupabaseClientMock))
});

const mockSupabaseInvalidResponse = (): SupabaseAuthResponse => ({
  data: { user: null },
  error: new Error('Invalid credentials')
});

const mockRedis = () => ({
  set: jest.fn(async () => undefined),
  exists: jest.fn(async () => 0)
});

const mockConfigService = () => ({
  get: jest.fn(() => 'value')
});

describe('AuthService', () => {
  it('issues tokens for valid login', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: mockPrismaService() },
        { provide: JwtService, useValue: mockJwtService() },
        { provide: ConfigService, useValue: mockConfigService() },
        { provide: SupabaseService, useValue: mockSupabaseService() },
        { provide: REDIS_CLIENT, useValue: mockRedis() }
      ]
    }).compile();

    const authService = moduleRef.get(AuthService);
    const result = await authService.login({ email: 'test@example.com', password: 'password123' });

    expect(result).toEqual({ accessToken: 'token', refreshToken: 'token' });
  });

  it('rejects invalid credentials', async () => {
    const supabaseMock = mockSupabaseService();
    const client = supabaseMock.getClient();
    client.auth.signInWithPassword.mockResolvedValue(mockSupabaseInvalidResponse());
    supabaseMock.getClient.mockReturnValue(client);

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: mockPrismaService() },
        { provide: JwtService, useValue: mockJwtService() },
        { provide: ConfigService, useValue: mockConfigService() },
        { provide: SupabaseService, useValue: supabaseMock },
        { provide: REDIS_CLIENT, useValue: mockRedis() }
      ]
    }).compile();

    const authService = moduleRef.get(AuthService);

    await expect(
      authService.login({ email: 'test@example.com', password: 'wrong' })
    ).rejects.toThrow('Invalid credentials');
  });

  it('satisfies property-based invariants', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: mockPrismaService() },
        { provide: JwtService, useValue: mockJwtService() },
        { provide: ConfigService, useValue: mockConfigService() },
        { provide: SupabaseService, useValue: mockSupabaseService() },
        { provide: REDIS_CLIENT, useValue: mockRedis() }
      ]
    }).compile();

    const authService = moduleRef.get(AuthService);

    await fc.assert(
      fc.asyncProperty(fc.string({ minLength: 5, maxLength: 20 }), fc.string({ minLength: 8, maxLength: 20 }), async (email, password) => {
        const dto: LoginDto = { email: `${email}@example.com`, password };
        const result = await authService.login(dto);
        expect(result.accessToken).toBeDefined();
        expect(result.refreshToken).toBeDefined();
      }),
      { numRuns: 10 }
    );
  });
});
