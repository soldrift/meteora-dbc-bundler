import {
  Transaction,
  TransactionMessage,
  VersionedTransaction,
  type Keypair,
} from '@solana/web3.js';

/** Jito bundles expect `VersionedTransaction`; Meteora SDK returns legacy `Transaction`. */
export function legacyTransactionToVersioned(
  tx: Transaction,
  signers: Keypair[]
): VersionedTransaction {
  if (!tx.feePayer || !tx.recentBlockhash) {
    throw new Error('Legacy transaction missing feePayer or recentBlockhash');
  }
  const message = new TransactionMessage({
    payerKey: tx.feePayer,
    recentBlockhash: tx.recentBlockhash,
    instructions: tx.instructions,
  }).compileToV0Message();
  const vtx = new VersionedTransaction(message);
  vtx.sign(signers);
  return vtx;
}
