/**
 * Offline smoke test: random keypairs, no send. Run: npm run example:build
 */
import { Keypair, Connection } from '@solana/web3.js';
import BN from 'bn.js';
import {
  buildCreateConfigAndPoolTx,
  buildCreateConfigAndPoolWithFirstBuyTxs,
  buildPoolSetupWithFirstBuyTx,
  createDbcClient,
  exampleCurveConfig,
  prepareTransaction,
  WRAPPED_SOL_MINT,
} from '../index.js';
import { exitIfHelp, HELP_EXAMPLE_BUILD } from './cli-help.js';

const rpc = process.env.RPC_URL ?? 'https://api.devnet.solana.com';

async function main() {
  exitIfHelp(process.argv.slice(2), 'example:build', HELP_EXAMPLE_BUILD);
  const connection = new Connection(rpc, 'confirmed');
  const client = createDbcClient(connection);

  const payer = Keypair.generate();
  const config = Keypair.generate();
  const baseMint = Keypair.generate();
  const poolCreator = payer;

  const curve = exampleCurveConfig(true);

  const configAndPool = await buildCreateConfigAndPoolTx(client, {
    payer: payer.publicKey,
    config: config.publicKey,
    feeClaimer: payer.publicKey,
    leftoverReceiver: payer.publicKey,
    quoteMint: WRAPPED_SOL_MINT,
    preCreatePoolParam: {
      baseMint: baseMint.publicKey,
      name: 'Demo',
      symbol: 'DEMO',
      uri: 'https://example.com/meta.json',
      poolCreator: poolCreator.publicKey,
    },
    ...curve,
  });

  await prepareTransaction(connection, configAndPool, payer.publicKey);
  console.log(
    'createConfigAndPool: instructions=',
    configAndPool.instructions.length,
    'serialized bytes~',
    configAndPool.serialize({ requireAllSignatures: false }).length
  );

  try {
    const poolWithBuy = await buildPoolSetupWithFirstBuyTx(
      connection,
      client,
      {
        baseMint: baseMint.publicKey,
        config: config.publicKey,
        name: 'Demo',
        symbol: 'DEMO',
        uri: 'https://example.com/meta.json',
        payer: payer.publicKey,
        poolCreator: poolCreator.publicKey,
      },
      {
        buyer: payer.publicKey,
        quoteAmountIn: 0.01,
        quoteMint: WRAPPED_SOL_MINT,
        minimumAmountOut: new BN(1),
        referralTokenAccount: null,
      }
    );
    await prepareTransaction(connection, poolWithBuy, payer.publicKey);
    console.log('createPoolWithFirstBuy: instructions=', poolWithBuy.instructions.length);
  } catch (e) {
    console.log(
      'createPoolWithFirstBuy skipped (needs existing on-chain config):',
      (e as Error).message
    );
  }

  const twoStep = await buildCreateConfigAndPoolWithFirstBuyTxs(connection, client, {
    payer: payer.publicKey,
    config: config.publicKey,
    feeClaimer: payer.publicKey,
    leftoverReceiver: payer.publicKey,
    quoteMint: WRAPPED_SOL_MINT,
    preCreatePoolParam: {
      baseMint: baseMint.publicKey,
      name: 'Demo',
      symbol: 'DEMO',
      uri: 'https://example.com/meta.json',
      poolCreator: poolCreator.publicKey,
    },
    ...curve,
    firstBuy: {
      buyer: payer.publicKey,
      quoteAmountIn: 0.01,
      quoteMint: WRAPPED_SOL_MINT,
      minimumAmountOut: new BN(1),
      referralTokenAccount: null,
    },
  });
  await prepareTransaction(connection, twoStep.createConfigTx, payer.publicKey);
  await prepareTransaction(connection, twoStep.createPoolWithFirstBuyTx, payer.publicKey);
  console.log(
    'two-step launch: createConfig ix=',
    twoStep.createConfigTx.instructions.length,
    'pool+firstBuy ix=',
    twoStep.createPoolWithFirstBuyTx.instructions.length
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
