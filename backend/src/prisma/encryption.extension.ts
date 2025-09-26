import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { encrypt, decrypt, type EncryptionEnvelope } from '@project/shared/utils';

const toJson = (envelope: EncryptionEnvelope): Prisma.JsonObject => ({
  iv: envelope.iv,
  ciphertext: envelope.ciphertext,
  tag: envelope.tag,
  salt: envelope.salt,
  iterations: envelope.iterations
});

const fromJson = (value: Prisma.JsonValue): EncryptionEnvelope | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const candidate = value as Record<string, unknown>;

  if (
    typeof candidate.iv === 'string' &&
    typeof candidate.ciphertext === 'string' &&
    typeof candidate.tag === 'string' &&
    typeof candidate.salt === 'string' &&
    typeof candidate.iterations === 'number'
  ) {
    return candidate as EncryptionEnvelope;
  }

  return null;
};

const deriveSecret = (baseSecret: string, identifier: string): string => {
  return createHash('sha256').update(`${identifier}:${baseSecret}`).digest('hex');
};

const encryptIfNeeded = async (
  value: unknown,
  baseSecret: string,
  identifier: string
): Promise<Prisma.JsonObject | null> => {
  if (typeof value !== 'string' || value.length === 0) {
    return null;
  }

  const secret = deriveSecret(baseSecret, identifier);
  const envelope = await encrypt(value, secret);
  return toJson(envelope);
};

const decryptIfNeeded = async (
  value: Prisma.JsonValue | null,
  baseSecret: string,
  identifier: string
): Promise<string | null> => {
  if (!value) {
    return null;
  }

  const envelope = fromJson(value);
  if (!envelope) {
    return null;
  }

  const secret = deriveSecret(baseSecret, identifier);
  return decrypt(envelope, secret);
};

export const createEncryptionExtension = (baseSecret: string) =>
  Prisma.defineExtension({
    name: 'encryption-extension',
    query: {
      user: {
        async create({ args, query }) {
          const identifier = args.data.email ?? randomUUID();
          if ('apiKey' in args.data && typeof args.data.apiKey === 'string') {
            args.data.apiKey = await encryptIfNeeded(args.data.apiKey, baseSecret, identifier);
          }

          const result = await query(args);

          if (result?.apiKey) {
            const decrypted = await decryptIfNeeded(result.apiKey, baseSecret, result.email);
            if (decrypted) {
              (result as unknown as { apiKey: string }).apiKey = decrypted;
            }
          }

          return result;
        },
        async update({ args, query }) {
          const identifier =
            (typeof args.where.email === 'string' && args.where.email) ||
            (typeof args.where.id === 'string' && args.where.id) ||
            'user';

          if (args.data && 'apiKey' in args.data && typeof args.data.apiKey === 'string') {
            args.data.apiKey = await encryptIfNeeded(args.data.apiKey, baseSecret, identifier);
          }

          const result = await query(args);

          if (result?.apiKey) {
            const decrypted = await decryptIfNeeded(result.apiKey, baseSecret, result.email);
            if (decrypted) {
              (result as unknown as { apiKey: string }).apiKey = decrypted;
            }
          }

          return result;
        },
        async findUnique({ args, query }) {
          const result = await query(args);
          if (!result) {
            return result;
          }

          if (result.apiKey) {
            const decrypted = await decryptIfNeeded(result.apiKey, baseSecret, result.email);
            if (decrypted) {
              (result as unknown as { apiKey: string }).apiKey = decrypted;
            }
          }

          return result;
        },
        async findMany({ args, query }) {
          const results = await query(args);
          return Promise.all(
            results.map(async (user) => {
              if (user.apiKey) {
                const decrypted = await decryptIfNeeded(user.apiKey, baseSecret, user.email);
                if (decrypted) {
                  (user as unknown as { apiKey: string }).apiKey = decrypted;
                }
              }
              return user;
            })
          );
        }
      },
      twilioConfig: {
        async create({ args, query }) {
          const identifier = args.data.user?.connect?.id ?? args.data.userId ?? 'twilio';

          for (const field of ['sid', 'token', 'phone'] as const) {
            if (field in args.data && typeof args.data[field] === 'string') {
              args.data[field] = await encryptIfNeeded(args.data[field], baseSecret, identifier);
            }
          }

          const result = await query(args);

          for (const field of ['sid', 'token', 'phone'] as const) {
            if (result && result[field]) {
              const decrypted = await decryptIfNeeded(result[field], baseSecret, identifier);
              if (decrypted) {
                (result as unknown as Record<string, string>)[field] = decrypted;
              }
            }
          }

          return result;
        },
        async update({ args, query }) {
          const identifier = args.where.id ?? 'twilio';

          for (const field of ['sid', 'token', 'phone'] as const) {
            if (field in args.data && typeof args.data[field] === 'string') {
              args.data[field] = await encryptIfNeeded(args.data[field], baseSecret, identifier);
            }
          }

          const result = await query(args);

          for (const field of ['sid', 'token', 'phone'] as const) {
            if (result && result[field]) {
              const decrypted = await decryptIfNeeded(result[field], baseSecret, identifier);
              if (decrypted) {
                (result as unknown as Record<string, string>)[field] = decrypted;
              }
            }
          }

          return result;
        },
        async findUnique({ args, query }) {
          const result = await query(args);
          if (!result) {
            return result;
          }

          const identifier = result.userId ?? args.where.id ?? 'twilio';

          for (const field of ['sid', 'token', 'phone'] as const) {
            if (result[field]) {
              const decrypted = await decryptIfNeeded(result[field], baseSecret, identifier);
              if (decrypted) {
                (result as unknown as Record<string, string>)[field] = decrypted;
              }
            }
          }

          return result;
        }
      }
    }
  });
