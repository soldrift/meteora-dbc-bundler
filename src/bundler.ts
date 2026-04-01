import {
  DynamicBondingCurveClient,
  getCurrentPoint,
  getTokenProgram,
  prepareSwapAmountParam,
  SwapMode,
  TokenType,
  type CreateConfigAndPoolParams,
  type CreateConfigAndPoolWithFirstBuyParams,
  type CreatePoolParams,
  type FirstBuyParams,
  type PoolConfig,
  type VirtualPool,
} from '@meteora-ag/dynamic-bonding-curve-sdk';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import {
  Connection,
  Transaction,
  type Commitment,
  type PublicKey,
  type SendOptions,
} from '@solana/web3.js';
import BN from 'bn.js';

function poolConfigHasFirstSwapMinFee(config: PoolConfig): boolean {
  const c = config as unknown as Record<string, unknown>;
  if (c.enableFirstSwapWithMinFee === true) {
    return true;
  }
  const poolFees = c.poolFees as Record<string, unknown> | undefined;
  return poolFees?.enableFirstSwapWithMinFee === true;
}

/** Heuristic for swap quotes: min-fee path only before any trading fees accrue on the pool. */
function inferEligibleForFirstSwapWithMinFee(virtualPool: VirtualPool, config: PoolConfig): boolean {
  if (!poolConfigHasFirstSwapMinFee(config)) {
    return false;
  }
  const m = virtualPool.metrics;
  const tb = new BN(m.totalTradingBaseFee.toString());
  const tq = new BN(m.totalTradingQuoteFee.toString());
  return tb.isZero() && tq.isZero();
}

async function getOwnerBaseTokenBalanceRaw(
  connection: Connection,
  virtualPool: VirtualPool,
  owner: PublicKey
): Promise<BN> {
  const tokenProgram = getTokenProgram(virtualPool.poolType as TokenType);
  const ata = getAssociatedTokenAddressSync(
    virtualPool.baseMint,
    owner,
    false,
    tokenProgram
  );
  try {
    const { value } = await connection.getTokenAccountBalance(ata);
    return new BN(value.amount);
  } catch {
    throw new Error(
      `No base token ATA or balance for this wallet. Expected ATA: ${ata.toBase58()} (mint ${virtualPool.baseMint.toBase58()})`
    );
  }
}

/** On-chain base token balance (smallest units) in the owner's ATA for this pool. */
export async function fetchOwnerBaseBalanceForPool(
  connection: Connection,
  client: DynamicBondingCurveClient,
  pool: PublicKey,
  owner: PublicKey
): Promise<BN> {
  const virtualPool = await client.state.getPool(pool);
  if (!virtualPool) {
    throw new Error(`Pool not found: ${pool.toBase58()}`);
  }
  return getOwnerBaseTokenBalanceRaw(connection, virtualPool, owner);
}

export function createDbcClient(
  connection: Connection,
  commitment: Commitment = 'confirmed'
): DynamicBondingCurveClient {
  return new DynamicBondingCurveClient(connection, commitment);
}

/** Assign fee payer and recent blockhash (required before signing). */
export async function prepareTransaction(
  connection: Connection,
  tx: Transaction,
  feePayer: PublicKey,
  commitment?: Commitment
): Promise<{ blockhash: string; lastValidBlockHeight: number }> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash(commitment);
  assignBlockhashToTransaction(tx, { blockhash, lastValidBlockHeight, feePayer });
  return { blockhash, lastValidBlockHeight };
}

/** Use one shared blockhash for every tx in a Jito bundle (fetch once, apply to each legacy tx). */
export function assignBlockhashToTransaction(
  tx: Transaction,
  info: { blockhash: string; lastValidBlockHeight: number; feePayer: PublicKey }
): void {
  tx.recentBlockhash = info.blockhash;
  tx.lastValidBlockHeight = info.lastValidBlockHeight;
  tx.feePayer = info.feePayer;
}

export type FirstBuyQuoteAmount = Omit<FirstBuyParams, 'buyAmount'> & {
  /** Human amount in quote token units (e.g. SOL when quote mint is wSOL). */
  quoteAmountIn: number;
  quoteMint: PublicKey;
};

/**
 * Single transaction: initialize pool under an existing config + append first buy (quote → base).
 * Config on chain must have been created with `enableFirstSwapWithMinFee: true` if the program requires it for bundled first swap.
 */
export async function buildPoolSetupWithFirstBuyTx(
  connection: Connection,
  client: DynamicBondingCurveClient,
  createPoolParam: CreatePoolParams,
  firstBuy: FirstBuyQuoteAmount
): Promise<Transaction> {
  const buyAmount = await prepareSwapAmountParam(
    firstBuy.quoteAmountIn,
    firstBuy.quoteMint,
    connection
  );
  const firstBuyParam: FirstBuyParams = {
    buyer: firstBuy.buyer,
    receiver: firstBuy.receiver,
    buyAmount,
    minimumAmountOut: firstBuy.minimumAmountOut,
    referralTokenAccount: firstBuy.referralTokenAccount ?? null,
  };
  return client.pool.createPoolWithFirstBuy({
    createPoolParam,
    firstBuyParam,
  });
}

/**
 * Single transaction: create config + create pool (no swap). Instructions are merged by the SDK.
 */
export async function buildCreateConfigAndPoolTx(
  client: DynamicBondingCurveClient,
  params: CreateConfigAndPoolParams
): Promise<Transaction> {
  return client.pool.createConfigAndPool(params);
}

export type CreateConfigPoolWithFirstBuyArgs = Omit<
  CreateConfigAndPoolWithFirstBuyParams,
  'firstBuyParam'
> & {
  firstBuy?: FirstBuyQuoteAmount;
};

/**
 * Two transactions (SDK design): (1) create config, (2) create pool + optional first buy.
 * Send `createConfigTx` first, confirm, then `createPoolWithFirstBuyTx` so the config account exists for `createPoolWithFirstBuyTx`.
 */
export async function buildCreateConfigAndPoolWithFirstBuyTxs(
  connection: Connection,
  client: DynamicBondingCurveClient,
  args: CreateConfigPoolWithFirstBuyArgs
): Promise<{ createConfigTx: Transaction; createPoolWithFirstBuyTx: Transaction }> {
  const { firstBuy, ...base } = args;
  let firstBuyParam: FirstBuyParams | undefined;
  if (firstBuy) {
    const buyAmount = await prepareSwapAmountParam(
      firstBuy.quoteAmountIn,
      firstBuy.quoteMint,
      connection
    );
    firstBuyParam = {
      buyer: firstBuy.buyer,
      receiver: firstBuy.receiver,
      buyAmount,
      minimumAmountOut: firstBuy.minimumAmountOut,
      referralTokenAccount: firstBuy.referralTokenAccount ?? null,
    };
  }
  return client.pool.createConfigAndPoolWithFirstBuy({
    ...base,
    firstBuyParam,
  });
}

export type SellBaseForQuoteParams = {
  /** Virtual pool (DBC pool) address. */
  pool: PublicKey;
  /** Wallet that owns the base token ATA (typically the payer). */
  owner: PublicKey;
  /**
   * Sell every base token in the owner's ATA for this pool's base mint (on-chain raw balance).
   * When true, `baseAmountHuman` is ignored.
   */
  sellAllBase?: boolean;
  /** Base token amount in human units (mint decimals). Used when `sellAllBase` is not true. */
  baseAmountHuman?: number;
  slippageBps?: number;
  referralTokenAccount?: PublicKey | null;
  payer?: PublicKey;
};

/**
 * Sell base tokens for quote on an existing DBC pool (`swapBaseForQuote: true`).
 * Uses `swapQuote2` for slippage-aware `minimumAmountOut`, then `swap2` (ExactIn).
 */
export async function buildSellBaseForQuoteTx(
  connection: Connection,
  client: DynamicBondingCurveClient,
  params: SellBaseForQuoteParams
): Promise<Transaction> {
  const virtualPool = await client.state.getPool(params.pool);
  if (!virtualPool) {
    throw new Error(`Pool not found: ${params.pool.toBase58()}`);
  }
  const poolConfig = await client.state.getPoolConfig(virtualPool.config);
  if (!poolConfig) {
    throw new Error('Pool config not found');
  }

  let amountIn: BN;
  if (params.sellAllBase) {
    amountIn = await getOwnerBaseTokenBalanceRaw(connection, virtualPool, params.owner);
    if (amountIn.isZero()) {
      throw new Error('Base token balance is zero; nothing to sell');
    }
  } else {
    const human = params.baseAmountHuman;
    if (human == null || !Number.isFinite(human) || human <= 0) {
      throw new Error('Set baseAmountHuman > 0 or pass sellAllBase: true');
    }
    amountIn = await prepareSwapAmountParam(human, virtualPool.baseMint, connection);
  }

  const currentPoint = await getCurrentPoint(connection, poolConfig.activationType);
  const eligible = inferEligibleForFirstSwapWithMinFee(virtualPool, poolConfig);

  const slippageBps = params.slippageBps ?? 100;
  const quote = client.pool.swapQuote2({
    virtualPool,
    config: poolConfig,
    swapBaseForQuote: true,
    hasReferral: false,
    eligibleForFirstSwapWithMinFee: eligible,
    currentPoint,
    slippageBps,
    swapMode: SwapMode.ExactIn,
    amountIn,
  });

  const minimumAmountOut = quote.minimumAmountOut;
  if (!minimumAmountOut) {
    throw new Error('swapQuote2 (ExactIn) did not return minimumAmountOut');
  }

  return client.pool.swap2({
    owner: params.owner,
    pool: params.pool,
    swapBaseForQuote: true,
    referralTokenAccount: params.referralTokenAccount ?? null,
    payer: params.payer ?? params.owner,
    swapMode: SwapMode.ExactIn,
    amountIn,
    minimumAmountOut,
  });
}

export type BuyQuoteForBaseParams = {
  pool: PublicKey;
  /** Wallet paying quote (SOL/wSOL/USDC, etc.) and receiving base. */
  owner: PublicKey;
  /** Quote token amount in human units (mint decimals of pool quote mint). */
  quoteAmountHuman: number;
  slippageBps?: number;
  referralTokenAccount?: PublicKey | null;
  payer?: PublicKey;
};

/**
 * Buy base with quote on an existing DBC pool (`swapBaseForQuote: false`).
 * Uses `swap2` + `swapQuote2` (ExactIn).
 */
export async function buildBuyQuoteForBaseTx(
  connection: Connection,
  client: DynamicBondingCurveClient,
  params: BuyQuoteForBaseParams
): Promise<Transaction> {
  const virtualPool = await client.state.getPool(params.pool);
  if (!virtualPool) {
    throw new Error(`Pool not found: ${params.pool.toBase58()}`);
  }
  const poolConfig = await client.state.getPoolConfig(virtualPool.config);
  if (!poolConfig) {
    throw new Error('Pool config not found');
  }

  const quoteAmountHuman = params.quoteAmountHuman;
  if (!Number.isFinite(quoteAmountHuman) || quoteAmountHuman <= 0) {
    throw new Error('quoteAmountHuman must be a positive number');
  }

  const amountIn = await prepareSwapAmountParam(
    quoteAmountHuman,
    poolConfig.quoteMint,
    connection
  );

  const currentPoint = await getCurrentPoint(connection, poolConfig.activationType);
  const eligible = inferEligibleForFirstSwapWithMinFee(virtualPool, poolConfig);
  const slippageBps = params.slippageBps ?? 100;

  const quote = client.pool.swapQuote2({
    virtualPool,
    config: poolConfig,
    swapBaseForQuote: false,
    hasReferral: false,
    eligibleForFirstSwapWithMinFee: eligible,
    currentPoint,
    slippageBps,
    swapMode: SwapMode.ExactIn,
    amountIn,
  });

  const minimumAmountOut = quote.minimumAmountOut;
  if (!minimumAmountOut) {
    throw new Error('swapQuote2 (ExactIn) did not return minimumAmountOut');
  }

  return client.pool.swap2({
    owner: params.owner,
    pool: params.pool,
    swapBaseForQuote: false,
    referralTokenAccount: params.referralTokenAccount ?? null,
    payer: params.payer ?? params.owner,
    swapMode: SwapMode.ExactIn,
    amountIn,
    minimumAmountOut,
  });
}

/** Sign and send one transaction. Caller must have set blockhash via {@link prepareTransaction}. */
export async function sendTransaction(
  connection: Connection,
  tx: Transaction,
  signers: import('@solana/web3.js').Signer[],
  options?: SendOptions
): Promise<string> {
  tx.sign(...signers);
  const sig = await connection.sendRawTransaction(tx.serialize(), options);
  await connection.confirmTransaction(sig, 'confirmed');
  return sig;
}
