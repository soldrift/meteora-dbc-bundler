import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import bs58 from 'bs58';
import { Keypair } from '@solana/web3.js';

/**
 * Load a Solana keypair from:
 * - Path to a JSON file (`solana-keygen` format: `[u8,...]` or `{ "secretKey": [...] }`)
 * - Inline JSON array string: `[1,2,...]`
 * - Base58-encoded 64-byte secret key (phantom / CLI export style)
 */
export function loadKeypair(secretOrPath: string, cwd: string = process.cwd()): Keypair {
  const s = secretOrPath.trim();
  if (!s) {
    throw new Error('Empty keypair input');
  }

  const asPath = resolve(cwd, s);
  if (
    (s.startsWith('.') || s.includes('/') || s.includes('\\') || s.endsWith('.json')) &&
    existsSync(asPath)
  ) {
    const parsed: unknown = JSON.parse(readFileSync(asPath, 'utf8'));
    const bytes = extractSecretBytes(parsed);
    return Keypair.fromSecretKey(bytes);
  }

  if (s.startsWith('[')) {
    const arr = JSON.parse(s) as number[];
    return Keypair.fromSecretKey(Uint8Array.from(arr));
  }

  return Keypair.fromSecretKey(bs58.decode(s));
}

export function loadKeypairOptional(
  secretOrPath: string | undefined,
  cwd?: string
): Keypair | undefined {
  if (!secretOrPath?.trim()) {
    return undefined;
  }
  return loadKeypair(secretOrPath, cwd);
}

function extractSecretBytes(parsed: unknown): Uint8Array {
  if (Array.isArray(parsed)) {
    return Uint8Array.from(parsed);
  }
  if (
    parsed &&
    typeof parsed === 'object' &&
    'secretKey' in parsed &&
    Array.isArray((parsed as { secretKey: unknown }).secretKey)
  ) {
    return Uint8Array.from((parsed as { secretKey: number[] }).secretKey);
  }
  throw new Error('Keypair file must be a JSON number[] or { "secretKey": number[] }');
}
