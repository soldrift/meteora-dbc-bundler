/**
 * DBC pool launch from `.env` + optional JSON (see repo `.env.example`).
 * Run: npm run launch
 */
import BN from 'bn.js';
import { Connection, type Keypair } from '@solana/web3.js';
import { loadLaunchConfig } from '../config/launch-config.js';
import {
  buildCreateConfigAndPoolTx,
  buildCreateConfigAndPoolWithFirstBuyTxs,
  buildPoolSetupWithFirstBuyTx,
  createDbcClient,
  exampleCurveConfig,
  prepareTransaction,
  sendTransaction,
} from '../index.js';
import { dedupeSigners } from '../utils/signers.js';
import { exitIfHelp, HELP_LAUNCH } from './cli-help.js';

async function main() {
  exitIfHelp(process.argv.slice(2), 'launch', HELP_LAUNCH);
  const cfg = loadLaunchConfig();
  const connection = new Connection(cfg.rpcUrl, cfg.commitment);
  const client = createDbcClient(connection, cfg.commitment);
  const curve = exampleCurveConfig(cfg.enableFirstSwapWithMinFee);

  const { payer, config, baseMint, poolCreator, buyer } = cfg.keys;
  if (!config || !baseMint) {
    throw new Error('Internal error: config and base mint keypairs are required for this mode');
  }

  const prePool = {
    baseMint: baseMint.publicKey,
    name: cfg.token.name,
    symbol: cfg.token.symbol,
    uri: cfg.token.uri,
    poolCreator: poolCreator.publicKey,
  };

  const buyerKp = buyer ?? payer;
  const firstBuyActive =
    cfg.firstBuy.enabled && cfg.firstBuy.quoteAmountIn > 0 && cfg.launchMode !== 'config_and_pool';

  const firstBuyPartial = firstBuyActive
    ? {
        buyer: buyerKp.publicKey,
        quoteAmountIn: cfg.firstBuy.quoteAmountIn,
        quoteMint: cfg.quoteMint,
        minimumAmountOut: new BN(cfg.firstBuy.minimumAmountOut),
        referralTokenAccount: null,
      }
    : undefined;

  if (cfg.launchMode === 'config_and_pool') {
    const tx = await buildCreateConfigAndPoolTx(client, {
      payer: payer.publicKey,
      config: config.publicKey,
      feeClaimer: cfg.feeClaimer,
      leftoverReceiver: cfg.leftoverReceiver,
      quoteMint: cfg.quoteMint,
      preCreatePoolParam: prePool,
      ...curve,
    });
    await prepareTransaction(connection, tx, payer.publicKey);
    const signers = dedupeSigners([payer, config, baseMint, poolCreator]);
    if (cfg.dryRun) {
      logDryRun('config_and_pool', tx.instructions.length, signers);
      return;
    }
    const sig = await sendTransaction(connection, tx, signers);
    console.log('config_and_pool signature:', sig);
    return;
  }

  if (cfg.launchMode === 'two_step_first_buy') {
    const { createConfigTx, createPoolWithFirstBuyTx } = await buildCreateConfigAndPoolWithFirstBuyTxs(
      connection,
      client,
      {
        payer: payer.publicKey,
        config: config.publicKey,
        feeClaimer: cfg.feeClaimer,
        leftoverReceiver: cfg.leftoverReceiver,
        quoteMint: cfg.quoteMint,
        preCreatePoolParam: prePool,
        ...curve,
        ...(firstBuyPartial ? { firstBuy: firstBuyPartial } : {}),
      }
    );
    await prepareTransaction(connection, createConfigTx, payer.publicKey);
    await prepareTransaction(connection, createPoolWithFirstBuyTx, payer.publicKey);

    const signersConfig = dedupeSigners([payer, config]);
    const signersPool = dedupeSigners(
      firstBuyPartial ? [payer, baseMint, poolCreator, buyerKp] : [payer, baseMint, poolCreator]
    );

    if (cfg.dryRun) {
      console.log('[dry-run] two_step_first_buy');
      console.log('  createConfig instructions:', createConfigTx.instructions.length);
      console.log('  createPool (+ optional first buy) instructions:', createPoolWithFirstBuyTx.instructions.length);
      console.log('  signers tx1:', signersConfig.map((k) => k.publicKey.toBase58()));
      console.log('  signers tx2:', signersPool.map((k) => k.publicKey.toBase58()));
      return;
    }

    const sig1 = await sendTransaction(connection, createConfigTx, signersConfig);
    console.log('createConfig signature:', sig1);
    const sig2 = await sendTransaction(connection, createPoolWithFirstBuyTx, signersPool);
    console.log('createPool (+ first buy) signature:', sig2);
    return;
  }

  if (cfg.launchMode === 'pool_first_buy') {
    if (!cfg.existingConfig) {
      throw new Error('pool_first_buy requires existingConfig');
    }
    if (!firstBuyPartial) {
      throw new Error('pool_first_buy requires first buy (FIRST_BUY_ENABLED + FIRST_BUY_QUOTE_AMOUNT > 0)');
    }

    const tx = await buildPoolSetupWithFirstBuyTx(
      connection,
      client,
      {
        baseMint: baseMint.publicKey,
        config: cfg.existingConfig,
        name: cfg.token.name,
        symbol: cfg.token.symbol,
        uri: cfg.token.uri,
        payer: payer.publicKey,
        poolCreator: poolCreator.publicKey,
      },
      firstBuyPartial
    );

    await prepareTransaction(connection, tx, payer.publicKey);
    const signers = dedupeSigners([payer, baseMint, poolCreator, buyerKp]);

    if (cfg.dryRun) {
      logDryRun('pool_first_buy', tx.instructions.length, signers);
      return;
    }
    const sig = await sendTransaction(connection, tx, signers);
    console.log('pool_first_buy signature:', sig);
  }
}

function logDryRun(label: string, ixCount: number, signers: Keypair[]) {
  console.log(`[dry-run] ${label}`);
  console.log('  instructions:', ixCount);
  console.log('  signers:', signers.map((k) => k.publicKey.toBase58()));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
