import { randomBytes, webcrypto } from 'node:crypto';
import vm from 'node:vm';
import acorn from 'acorn';
import * as acornWalk from 'acorn-walk';
import type { EncryptionEnvelope } from './types.js';

const HKDF_HASH = 'sha256';
const AES_ALGORITHM = 'AES-GCM';
const AES_KEY_LENGTH = 256;
const IV_LENGTH_BYTES = 12;
const PBKDF2_MIN_ITERATIONS = 100000;
const AUTH_TAG_LENGTH = 16;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const { subtle } = webcrypto;

const UNSAFE_IDENTIFIERS = new Set([
  'process',
  'require',
  'module',
  'global',
  'globalThis',
  'eval',
  'Function',
  'constructor'
]);

export async function deriveKeyFromPassword(
  password: string,
  salt: Uint8Array,
  iterations: number = PBKDF2_MIN_ITERATIONS
): Promise<CryptoKey> {
  const keyMaterial = await subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveKey'
  ]);

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: HKDF_HASH,
      salt,
      iterations
    },
    keyMaterial,
    {
      name: AES_ALGORITHM,
      length: AES_KEY_LENGTH
    },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encrypt(payload: string, password: string): Promise<EncryptionEnvelope> {
  const iterations = PBKDF2_MIN_ITERATIONS;
  const salt = randomBytes(16);
  const iv = randomBytes(IV_LENGTH_BYTES);
  const key = await deriveKeyFromPassword(password, salt, iterations);
  const encoded = encoder.encode(payload);

  const ciphertextBuffer = await subtle.encrypt(
    {
      name: AES_ALGORITHM,
      iv
    },
    key,
    encoded
  );

  const buffer = Buffer.from(ciphertextBuffer);
  const tag = buffer.subarray(buffer.length - AUTH_TAG_LENGTH);
  const ciphertext = buffer.subarray(0, buffer.length - AUTH_TAG_LENGTH);

  return {
    salt: salt.toString('base64'),
    iterations,
    iv: iv.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    tag: tag.toString('base64')
  };
}

export async function decrypt(envelope: EncryptionEnvelope, password: string): Promise<string> {
  const salt = Buffer.from(envelope.salt, 'base64');
  const iv = Buffer.from(envelope.iv, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');

  const key = await deriveKeyFromPassword(password, salt, envelope.iterations);
  const decrypted = await subtle.decrypt(
    {
      name: AES_ALGORITHM,
      iv
    },
    key,
    Buffer.concat([ciphertext, tag])
  );

  return decoder.decode(decrypted);
}

export function sandboxEval<TArgs extends Record<string, unknown>, TResult>(
  code: string,
  context: TArgs
): TResult {
  const ast = acorn.parse(code, { ecmaVersion: 'latest' });

  acornWalk.simple(ast, {
    Identifier(node: { name: string }) {
      if (UNSAFE_IDENTIFIERS.has(node.name)) {
        throw new Error(`Unsafe identifier usage detected: ${node.name}`);
      }
    }
  });

  const sandbox = vm.createContext({ ...context });
  const script = new vm.Script(`"use strict"; (${code})`);
  return script.runInContext(sandbox, { timeout: 1000, displayErrors: false });
}
