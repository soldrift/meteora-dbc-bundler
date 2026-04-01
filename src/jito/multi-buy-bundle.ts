import type { Connection, Commitment, PublicKey, VersionedTransaction } from '@solana/web3.js';
import {
  assignBlockhashToTransaction,
  buildBuyQuoteForBaseTx,
  createDbcClient,
} from '../bundler.js';
import { legacyTransactionToVersioned } from './legacy-to-versioned.js';
import type { BundleBuyLeg } from './load-bundle-buyers.js';

export type { BundleBuyLeg } from './load-bundle-buyers.js';

type DbcClient = ReturnType<typeof createDbcClient>;

/**
 * Build signed VersionedTransactions: one quote→base buy per wallet, sharing one blockhash (Jito bundle–ready).
 *
 * **Curve caveat:** quotes use the pool state fetched before the bundle. Inside the bundle, txs run in order;
 * later legs can fail slippage or behave differently once earlier buys move the curve. Use higher `slippageBps`
 * for multi-leg bundles or simulate off-chain.
 */
export async function buildMultiWalletBuyBundleVersionedTxs(
  connection: Connection,
  client: DbcClient,
  pool: PublicKey,
  legs: BundleBuyLeg[],
  opts?: { slippageBps?: number; commitment?: Commitment }
): Promise<{
  versioned: VersionedTransaction[];
  blockhash: string;
  lastValidBlockHeight: number;
}> {
  const commitment = opts?.commitment ?? 'confirmed';
  if (legs.length === 0) {
    throw new Error('At least one buyer leg is required');
  }
  if (legs.length > 4) {
    throw new Error(
      'At most 4 buy transactions: Jito bundle limit is 5 packets including the tip transaction'
    );
  }

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash(commitment);
  const slippageBps = opts?.slippageBps ?? 300;

  const versioned: VersionedTransaction[] = [];
  for (const leg of legs) {
    const tx = await buildBuyQuoteForBaseTx(connection, client, {
      pool,
      owner: leg.keypair.publicKey,
      quoteAmountHuman: leg.quoteAmountHuman,
      slippageBps,
      referralTokenAccount: null,
      payer: leg.keypair.publicKey,
    });
    assignBlockhashToTransaction(tx, {
      blockhash,
      lastValidBlockHeight,
      feePayer: leg.keypair.publicKey,
    });
    versioned.push(legacyTransactionToVersioned(tx, [leg.keypair]));
  }

  return { versioned, blockhash, lastValidBlockHeight };
}
