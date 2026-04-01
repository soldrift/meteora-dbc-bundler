/**
 * Request devnet SOL for ./keys/payer.json using RPC_URL from .env.
 * Run: npm run devnet:fund
 * Optional: LAMPORTS=3000000000 (default 2 SOL)
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
import { Connection, Keypair, LAMPORTS_PER_SOL } from '@solana/web3.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
loadDotenv({ path: resolve(root, '.env') });

const payerPath = resolve(root, 'keys', 'payer.json');
if (!existsSync(payerPath)) {
  console.error('Missing keys/payer.json — run npm run devnet:setup first.');
  process.exit(1);
}

const secret = JSON.parse(readFileSync(payerPath, 'utf8')) as number[];
const payer = Keypair.fromSecretKey(Uint8Array.from(secret));

const rpc = process.env.RPC_URL?.trim() || 'https://api.devnet.solana.com';
const lamports = parseInt(process.env.LAMPORTS ?? String(2 * LAMPORTS_PER_SOL), 10);

const connection = new Connection(rpc, 'confirmed');

async function main() {
  console.log('RPC:', rpc);
  console.log('Payer:', payer.publicKey.toBase58());
  console.log('Requesting airdrop (lamports):', lamports);
  try {
    const sig = await connection.requestAirdrop(payer.publicKey, lamports);
    await connection.confirmTransaction(sig, 'confirmed');
    const bal = await connection.getBalance(payer.publicKey);
    console.log('Airdrop ok:', sig);
    console.log('Balance (SOL):', bal / LAMPORTS_PER_SOL);
  } catch (e) {
    console.error('Airdrop failed (rate limits are common on public devnet):', (e as Error).message);
    console.error('\nTry again later, use another RPC, or run manually:');
    console.error(
      `  solana airdrop 2 ${payer.publicKey.toBase58()} --url devnet`
    );
    process.exit(1);
  }
}

main();
