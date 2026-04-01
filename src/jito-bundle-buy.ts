/**
 * Multi-wallet DBC buys in one Jito bundle (mainnet-style block engine).
 *
 * Env:
 *   RPC_URL, DBC_POOL_ADDRESS, JITO_BLOCK_ENGINE_URL (e.g. mainnet.block-engine.jito.wtf:443)
 *   BUNDLE_BUYERS_JSON — path to JSON: [{ "keypairFile": "./keys/b1.json", "quoteAmountHuman": 0.01 }, ...]
 *   TIP_PAYER_KEYPAIR_FILE (or TIP_PAYER_SECRET_KEY) — funds Jito tip
 *   JITO_TIP_LAMPORTS (default 10000)
 *   BUNDLE_SLIPPAGE_BPS (default 300)
 *   DRY_RUN=true — print legs only, no gRPC
 *
 * Jito is aimed at mainnet; devnet support is limited. Legal / ToS are your responsibility.
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { bundle, searcher } from 'jito-ts';
import { Connection, PublicKey } from '@solana/web3.js';
import { loadKeypair } from './config/keypair.js';
import { createDbcClient } from './bundler.js';
import {
  buildMultiWalletBuyBundleVersionedTxs,
  type BundleBuyLeg,
} from './jito/multi-buy-bundle.js';

type BuyerJson = { keypairFile?: string; secretKey?: string; quoteAmountHuman: number };

function envBool(name: string, fallback: boolean): boolean {
  const v = process.env[name];
  if (v === undefined || v === '') {
    return fallback;
  }
  return !/^(0|false|no|off)$/i.test(v.trim());
}

function loadBuyersJson(path: string, cwd: string): BundleBuyLeg[] {
  const abs = resolve(cwd, path);
  if (!existsSync(abs)) {
    throw new Error(`BUNDLE_BUYERS_JSON not found: ${abs}`);
  }
  const rows = JSON.parse(readFileSync(abs, 'utf8')) as BuyerJson[];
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

async function main() {
  const cwd = process.cwd();
  loadDotenv({ path: resolve(cwd, '.env') });

  const rpcUrl = process.env.RPC_URL?.trim();
  if (!rpcUrl) {
    throw new Error('RPC_URL is required');
  }
  const poolStr = process.env.DBC_POOL_ADDRESS?.trim() || process.env.POOL_ADDRESS?.trim();
  if (!poolStr) {
    throw new Error('DBC_POOL_ADDRESS is required');
  }
  const buyersPath = process.env.BUNDLE_BUYERS_JSON?.trim();
  if (!buyersPath) {
    throw new Error('BUNDLE_BUYERS_JSON is required (path to JSON array of buyers)');
  }

  const jitoUrl = process.env.JITO_BLOCK_ENGINE_URL?.trim();
  if (!jitoUrl && !envBool('DRY_RUN', true)) {
    throw new Error('JITO_BLOCK_ENGINE_URL is required when DRY_RUN is false');
  }

  const tipFile = process.env.TIP_PAYER_KEYPAIR_FILE?.trim();
  const tipSecret = process.env.TIP_PAYER_SECRET_KEY?.trim();
  if (!tipFile && !tipSecret && !envBool('DRY_RUN', true)) {
    throw new Error('TIP_PAYER_KEYPAIR_FILE or TIP_PAYER_SECRET_KEY is required when sending');
  }

  const tipLamports = parseInt(process.env.JITO_TIP_LAMPORTS ?? '10000', 10);
  const slippageBps = parseInt(process.env.BUNDLE_SLIPPAGE_BPS ?? '300', 10);
  const commitment = (process.env.COMMITMENT?.trim() || 'confirmed') as 'processed' | 'confirmed' | 'finalized';
  const dryRun = envBool('DRY_RUN', true);

  const legs = loadBuyersJson(buyersPath, cwd);
  const connection = new Connection(rpcUrl, commitment);
  const client = createDbcClient(connection, commitment);
  const pool = new PublicKey(poolStr);

  const { versioned, blockhash, lastValidBlockHeight } = await buildMultiWalletBuyBundleVersionedTxs(
    connection,
    client,
    pool,
    legs,
    { slippageBps, commitment }
  );

  console.log('Pool:', pool.toBase58());
  console.log('Buy legs:', legs.length);
  console.log('Shared blockhash:', blockhash.slice(0, 16) + '…');
  legs.forEach((l, i) => {
    console.log(`  ${i + 1}. ${l.keypair.publicKey.toBase58()}  quoteAmountHuman=${l.quoteAmountHuman}`);
  });

  if (dryRun) {
    console.log('\n[dry-run] Built', versioned.length, 'VersionedTransactions. No Jito submit.');
    console.log('Set DRY_RUN=false and JITO_BLOCK_ENGINE_URL to submit (e.g. mainnet.block-engine.jito.wtf:443).');
    return;
  }

  const tipPayer = tipFile ? loadKeypair(tipFile, cwd) : loadKeypair(tipSecret!, cwd);

  const searcherClient = searcher.searcherClient(jitoUrl!);
  const tipAccountsRes = await searcherClient.getTipAccounts();
  if (!tipAccountsRes.ok) {
    throw tipAccountsRes.error;
  }
  const tipPk = new PublicKey(tipAccountsRes.value[0]);

  const jitoBundle = new bundle.Bundle(versioned, 5);
  const tipAdd = jitoBundle.addTipTx(tipPayer, tipLamports, tipPk, blockhash);
  if (tipAdd instanceof Error) {
    throw tipAdd;
  }

  const sent = await searcherClient.sendBundle(jitoBundle);
  if (!sent.ok) {
    throw sent.error;
  }

  console.log('Jito bundle submitted. UUID:', sent.value);
  console.log('lastValidBlockHeight (for reference):', lastValidBlockHeight);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
