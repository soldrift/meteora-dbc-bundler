/**
 * Multi-wallet DBC buys in one Jito bundle (mainnet-oriented block engine).
 * Run: npm run bundle:buy
 */
import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { bundle, searcher } from 'jito-ts';
import { Connection, PublicKey } from '@solana/web3.js';
import { loadKeypair } from '../config/keypair.js';
import { createDbcClient } from '../bundler.js';
import { buildMultiWalletBuyBundleVersionedTxs } from '../jito/multi-buy-bundle.js';
import { loadBundleBuyersFromJson } from '../jito/load-bundle-buyers.js';
import { envBool } from '../utils/env.js';
import { exitIfHelp, HELP_BUNDLE_BUY } from './cli-help.js';

async function main() {
  exitIfHelp(process.argv.slice(2), 'bundle:buy', HELP_BUNDLE_BUY);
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

  const legs = loadBundleBuyersFromJson(buyersPath, cwd);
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
