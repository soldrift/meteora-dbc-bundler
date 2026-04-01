/**
 * Sell base → quote on an existing DBC pool.
 * Full balance: omit SELL_BASE_AMOUNT or set `all`. Partial: numeric SELL_BASE_AMOUNT.
 * Run: npm run sell
 */
import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { Connection, PublicKey } from '@solana/web3.js';
import { loadKeypair } from '../config/keypair.js';
import {
  buildSellBaseForQuoteTx,
  createDbcClient,
  fetchOwnerBaseBalanceForPool,
  prepareTransaction,
  sendTransaction,
} from '../index.js';
import { envBool } from '../utils/env.js';
import { exitIfHelp, HELP_SELL } from './cli-help.js';

async function main() {
  exitIfHelp(process.argv.slice(2), 'sell', HELP_SELL);
  const cwd = process.cwd();
  loadDotenv({ path: resolve(cwd, '.env') });

  const rpcUrl = process.env.RPC_URL?.trim();
  if (!rpcUrl) {
    throw new Error('RPC_URL is required');
  }

  const poolStr = process.env.DBC_POOL_ADDRESS?.trim() || process.env.POOL_ADDRESS?.trim();
  if (!poolStr) {
    throw new Error('Set DBC_POOL_ADDRESS (virtual pool pubkey) in .env');
  }

  const amountStr = process.env.SELL_BASE_AMOUNT?.trim();
  let sellAllBase: boolean;
  let baseAmountHuman: number | undefined;
  if (!amountStr || /^all$/i.test(amountStr)) {
    sellAllBase = true;
  } else {
    const n = parseFloat(amountStr);
    if (!Number.isFinite(n) || n <= 0) {
      throw new Error('SELL_BASE_AMOUNT must be a positive number, "all", or omit for full balance');
    }
    sellAllBase = false;
    baseAmountHuman = n;
  }

  const slippageBps = parseInt(process.env.SLIPPAGE_BPS ?? '100', 10);
  const commitment = (process.env.COMMITMENT?.trim() || 'confirmed') as 'processed' | 'confirmed' | 'finalized';
  const dryRun = envBool('DRY_RUN', true);

  const payerFile = process.env.PAYER_KEYPAIR_FILE?.trim();
  const payerSecret = process.env.PAYER_SECRET_KEY?.trim();
  if (!payerFile && !payerSecret) {
    throw new Error('Set PAYER_KEYPAIR_FILE or PAYER_SECRET_KEY');
  }
  const payer = payerFile ? loadKeypair(payerFile, cwd) : loadKeypair(payerSecret!, cwd);

  const connection = new Connection(rpcUrl, commitment);
  const client = createDbcClient(connection, commitment);
  const pool = new PublicKey(poolStr);

  if (sellAllBase) {
    const raw = await fetchOwnerBaseBalanceForPool(connection, client, pool, payer.publicKey);
    console.log('Base balance to sell (raw / smallest units):', raw.toString());
    if (raw.isZero()) {
      throw new Error('Base token balance is zero');
    }
  }

  const tx = await buildSellBaseForQuoteTx(connection, client, {
    pool,
    owner: payer.publicKey,
    sellAllBase,
    baseAmountHuman,
    slippageBps,
    referralTokenAccount: null,
    payer: payer.publicKey,
  });

  await prepareTransaction(connection, tx, payer.publicKey);

  if (dryRun) {
    console.log('[dry-run] sell base → quote');
    console.log('  pool:', pool.toBase58());
    console.log('  mode:', sellAllBase ? 'full wallet balance (ATA)' : `partial human amount ${baseAmountHuman}`);
    console.log('  slippageBps:', slippageBps);
    console.log('  instructions:', tx.instructions.length);
    console.log('  signers:', [payer.publicKey.toBase58()]);
    return;
  }

  const sig = await sendTransaction(connection, tx, [payer]);
  console.log('sell signature:', sig);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
