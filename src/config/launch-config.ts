import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { PublicKey } from '@solana/web3.js';
import { loadKeypair } from './keypair.js';
import type { Keypair } from '@solana/web3.js';

export type LaunchMode = 'config_and_pool' | 'two_step_first_buy' | 'pool_first_buy';

export type LaunchTokenMeta = {
  name: string;
  symbol: string;
  uri: string;
};

export type LaunchFirstBuyJson = {
  enabled?: boolean;
  quoteAmountIn?: number;
  /** String integer for BN (min base out). */
  minimumAmountOut?: string;
};

export type LaunchJsonFile = {
  launchMode?: LaunchMode;
  rpcUrl?: string;
  commitment?: 'processed' | 'confirmed' | 'finalized';
  token?: LaunchTokenMeta;
  quoteMint?: string;
  feeClaimer?: string;
  leftoverReceiver?: string;
  poolCreator?: string;
  /** For `pool_first_buy`: existing Meteora config account. */
  existingConfig?: string;
  firstBuy?: LaunchFirstBuyJson;
  /** Passed to `exampleCurveConfig()` when using bundled first swap. */
  enableFirstSwapWithMinFee?: boolean;
  /** Prefer keypair *files* in JSON; avoid committing raw `*SecretKey` fields. Env overrides JSON. */
  payerKeypairFile?: string;
  payerSecretKey?: string;
  configKeypairFile?: string;
  configSecretKey?: string;
  baseMintKeypairFile?: string;
  baseMintSecretKey?: string;
  buyerKeypairFile?: string;
  buyerSecretKey?: string;
  poolCreatorKeypairFile?: string;
  poolCreatorSecretKey?: string;
};

export type ResolvedLaunchConfig = {
  rpcUrl: string;
  commitment: 'processed' | 'confirmed' | 'finalized';
  launchMode: LaunchMode;
  token: LaunchTokenMeta;
  quoteMint: PublicKey;
  feeClaimer: PublicKey;
  leftoverReceiver: PublicKey;
  poolCreator: PublicKey;
  existingConfig: PublicKey | null;
  firstBuy: {
    enabled: boolean;
    quoteAmountIn: number;
    minimumAmountOut: string;
  };
  enableFirstSwapWithMinFee: boolean;
  dryRun: boolean;
  /** Keypairs from .env (overrides) or JSON file paths / secrets. */
  keys: {
    payer: Keypair;
    config: Keypair | null;
    baseMint: Keypair | null;
    /** Signs pool creation; defaults to payer when omitted. */
    poolCreator: Keypair;
    buyer: Keypair | null;
  };
};

function readJsonConfig(path: string): LaunchJsonFile {
  const abs = resolve(process.cwd(), path);
  if (!existsSync(abs)) {
    throw new Error(`DBC_CONFIG_JSON file not found: ${abs}`);
  }
  return JSON.parse(readFileSync(abs, 'utf8')) as LaunchJsonFile;
}

function envBool(name: string, fallback: boolean): boolean {
  const v = process.env[name];
  if (v === undefined || v === '') {
    return fallback;
  }
  return !/^(0|false|no|off)$/i.test(v.trim());
}

function pickString(
  envKey: string,
  jsonVal: string | undefined,
  fallback?: string
): string | undefined {
  const e = process.env[envKey]?.trim();
  if (e) {
    return e;
  }
  if (jsonVal?.trim()) {
    return jsonVal.trim();
  }
  return fallback;
}

/**
 * Loads `.env` from cwd, then merges optional JSON (`DBC_CONFIG_JSON` or `CONFIG_JSON_PATH`) with environment variables (env wins).
 */
export function loadLaunchConfig(cwd: string = process.cwd()): ResolvedLaunchConfig {
  loadDotenv({ path: resolve(cwd, '.env') });

  const jsonPath = process.env.DBC_CONFIG_JSON?.trim() || process.env.CONFIG_JSON_PATH?.trim();
  const json: LaunchJsonFile = jsonPath ? readJsonConfig(jsonPath) : {};

  const rpcUrl =
    process.env.RPC_URL?.trim() || json.rpcUrl?.trim() || 'https://api.devnet.solana.com';
  const commitment = (process.env.COMMITMENT?.trim() ||
    json.commitment ||
    'confirmed') as ResolvedLaunchConfig['commitment'];

  const launchMode = (pickString('LAUNCH_MODE', json.launchMode, 'two_step_first_buy') ||
    'two_step_first_buy') as LaunchMode;

  const name = pickString('TOKEN_NAME', json.token?.name) || '';
  const symbol = pickString('TOKEN_SYMBOL', json.token?.symbol) || '';
  const uri = pickString('TOKEN_URI', json.token?.uri) || '';
  if (!name || !symbol || !uri) {
    throw new Error('Set token name, symbol, and uri via JSON `token` or TOKEN_NAME / TOKEN_SYMBOL / TOKEN_URI');
  }

  const quoteMintStr = pickString('QUOTE_MINT', json.quoteMint, 'So11111111111111111111111111111111111111112');
  const quoteMint = new PublicKey(quoteMintStr!);

  const payer = loadRequiredKeypair(
    'PAYER',
    json.payerKeypairFile,
    json.payerSecretKey,
    cwd
  );
  const feeClaimerStr = pickString('FEE_CLAIMER', json.feeClaimer);
  const leftoverStr = pickString('LEFTOVER_RECEIVER', json.leftoverReceiver);
  const poolCreatorStr = pickString('POOL_CREATOR', json.poolCreator);

  const feeClaimer = new PublicKey(feeClaimerStr || payer.publicKey.toBase58());
  const leftoverReceiver = new PublicKey(leftoverStr || payer.publicKey.toBase58());
  const poolCreator = new PublicKey(poolCreatorStr || payer.publicKey.toBase58());

  const existingStr = pickString('EXISTING_CONFIG', json.existingConfig);
  const existingConfig = existingStr ? new PublicKey(existingStr) : null;

  const firstEnabled = envBool('FIRST_BUY_ENABLED', json.firstBuy?.enabled ?? true);
  const quoteAmountIn = parseFloat(
    process.env.FIRST_BUY_QUOTE_AMOUNT ?? String(json.firstBuy?.quoteAmountIn ?? 0)
  );
  const minimumAmountOut =
    process.env.FIRST_BUY_MIN_OUT?.trim() || json.firstBuy?.minimumAmountOut || '1';

  const enableFirstSwapWithMinFee = envBool(
    'ENABLE_FIRST_SWAP_MIN_FEE',
    json.enableFirstSwapWithMinFee ?? true
  );

  const dryRun = envBool('DRY_RUN', true);

  const config = loadOptionalKeypair(
    'CONFIG',
    json.configKeypairFile,
    json.configSecretKey,
    cwd
  );
  const baseMint = loadOptionalKeypair(
    'BASE_MINT',
    json.baseMintKeypairFile,
    json.baseMintSecretKey,
    cwd
  );
  const buyer = loadOptionalKeypair('BUYER', json.buyerKeypairFile, json.buyerSecretKey, cwd);
  const poolCreatorKp =
    loadOptionalKeypair(
      'POOL_CREATOR',
      json.poolCreatorKeypairFile,
      json.poolCreatorSecretKey,
      cwd
    ) ?? payer;
  if (!poolCreatorKp.publicKey.equals(poolCreator)) {
    throw new Error(
      'POOL_CREATOR pubkey must match the public key of POOL_CREATOR_KEYPAIR_FILE / POOL_CREATOR_SECRET_KEY (or omit pool creator keys to use payer)'
    );
  }

  if (launchMode === 'config_and_pool' || launchMode === 'two_step_first_buy') {
    if (!config) {
      throw new Error('CONFIG keypair: set CONFIG_KEYPAIR_FILE / CONFIG_SECRET_KEY (env or JSON)');
    }
    if (!baseMint) {
      throw new Error('BASE_MINT keypair: set BASE_MINT_KEYPAIR_FILE / BASE_MINT_SECRET_KEY (env or JSON)');
    }
  }

  if (launchMode === 'pool_first_buy') {
    if (!existingConfig) {
      throw new Error('EXISTING_CONFIG (or json existingConfig) is required for pool_first_buy');
    }
    if (!baseMint) {
      throw new Error('BASE_MINT keypair: set BASE_MINT_KEYPAIR_FILE / BASE_MINT_SECRET_KEY (env or JSON)');
    }
  }

  return {
    rpcUrl,
    commitment,
    launchMode,
    token: { name, symbol, uri },
    quoteMint,
    feeClaimer,
    leftoverReceiver,
    poolCreator,
    existingConfig,
    firstBuy: {
      enabled: firstEnabled,
      quoteAmountIn,
      minimumAmountOut,
    },
    enableFirstSwapWithMinFee,
    dryRun,
    keys: {
      payer,
      config: config ?? null,
      baseMint: baseMint ?? null,
      poolCreator: poolCreatorKp,
      buyer: buyer ?? null,
    },
  };
}

function loadRequiredKeypair(
  envPrefix: 'PAYER',
  jsonFile: string | undefined,
  jsonSecret: string | undefined,
  cwd: string
): Keypair {
  const file = process.env[`${envPrefix}_KEYPAIR_FILE`]?.trim() || jsonFile?.trim();
  const secret = process.env[`${envPrefix}_SECRET_KEY`]?.trim() || jsonSecret?.trim();
  if (file) {
    return loadKeypair(file, cwd);
  }
  if (secret) {
    return loadKeypair(secret, cwd);
  }
  throw new Error(`Set ${envPrefix}_KEYPAIR_FILE or ${envPrefix}_SECRET_KEY (in .env or JSON)`);
}

function loadOptionalKeypair(
  envPrefix: 'CONFIG' | 'BASE_MINT' | 'BUYER' | 'POOL_CREATOR',
  jsonFile: string | undefined,
  jsonSecret: string | undefined,
  cwd: string
): Keypair | undefined {
  const file = process.env[`${envPrefix}_KEYPAIR_FILE`]?.trim() || jsonFile?.trim();
  const secret = process.env[`${envPrefix}_SECRET_KEY`]?.trim() || jsonSecret?.trim();
  if (file) {
    return loadKeypair(file, cwd);
  }
  if (secret) {
    return loadKeypair(secret, cwd);
  }
  return undefined;
}
