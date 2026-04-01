import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Keypair } from '@solana/web3.js';
import { loadKeypair } from '../config/keypair.js';

export type BundleBuyerJsonRow = {
  keypairFile?: string;
  secretKey?: string;
  quoteAmountHuman: number;
};

export type BundleBuyLeg = {
  keypair: Keypair;
  quoteAmountHuman: number;
};

export function loadBundleBuyersFromJson(path: string, cwd: string): BundleBuyLeg[] {
  const abs = resolve(cwd, path);
  if (!existsSync(abs)) {
    throw new Error(`BUNDLE_BUYERS_JSON not found: ${abs}`);
  }
  const rows = JSON.parse(readFileSync(abs, 'utf8')) as BundleBuyerJsonRow[];
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('BUNDLE_BUYERS_JSON must be a non-empty array');
  }
  return rows.map((row, i) => {
    const q = row.quoteAmountHuman;
    if (typeof q !== 'number' || !Number.isFinite(q) || q <= 0) {
      throw new Error(`Invalid quoteAmountHuman at index ${i}`);
    }
    const f = row.keypairFile?.trim();
    const s = row.secretKey?.trim();
    if (!f && !s) {
      throw new Error(`Buyer ${i}: set keypairFile or secretKey`);
    }
    const kp = f ? loadKeypair(f, cwd) : loadKeypair(s!, cwd);
    return { keypair: kp, quoteAmountHuman: q };
  });
}
