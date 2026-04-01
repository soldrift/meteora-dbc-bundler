import type { Keypair } from '@solana/web3.js';

/** One signature per distinct public key (order preserved first-seen). */
export function dedupeSigners(signers: Keypair[]): Keypair[] {
  const m = new Map<string, Keypair>();
  for (const s of signers) {
    m.set(s.publicKey.toBase58(), s);
  }
  return [...m.values()];
}
