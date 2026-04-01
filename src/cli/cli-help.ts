/**
 * Shared `--help` / `-h` for CLI entrypoints (run via npm scripts).
 */
const BIN = 'meteora-dbc-bundler';

export function exitIfHelp(argv: string[], command: string, body: string): void {
  if (!argv.some((a) => a === '--help' || a === '-h')) {
    return;
  }
  console.log(`${BIN} — ${command}\n\n${body.trim()}\n`);
  process.exit(0);
}

export const HELP_LAUNCH = `
Create Meteora DBC config/pool from .env (and optional JSON).

  npm run launch
  npm run launch -- --help

Config
  • Copy .env.example → .env; optionally set DBC_CONFIG_JSON=./config.devnet.json
  • Env overrides JSON when both define the same key

Key env vars
  RPC_URL, DRY_RUN, LAUNCH_MODE, PAYER_KEYPAIR_FILE, CONFIG_KEYPAIR_FILE,
  BASE_MINT_KEYPAIR_FILE, QUOTE_MINT, TOKEN_*, FIRST_BUY_*

LAUNCH_MODE
  config_and_pool     — one tx: config + pool (no first buy in this path)
  two_step_first_buy  — tx1: config; tx2: pool + optional first buy
  pool_first_buy      — pool + first buy using EXISTING_CONFIG on-chain

Docs: README.md`;

export const HELP_SELL = `
Sell pool base mint for quote on an existing DBC pool.

  npm run sell
  npm run sell -- --help

Key env vars
  RPC_URL, DBC_POOL_ADDRESS (or POOL_ADDRESS)
  PAYER_KEYPAIR_FILE or PAYER_SECRET_KEY
  SELL_BASE_AMOUNT — omit or "all" = sell full ATA balance; else numeric partial
  SLIPPAGE_BPS, COMMITMENT, DRY_RUN

Docs: README.md`;

export const HELP_BUNDLE_BUY = `
Build multiple quote→base buys as VersionedTransactions with one blockhash; optionally submit as a Jito bundle.

  npm run bundle:buy
  npm run bundle:buy -- --help

Key env vars
  RPC_URL, DBC_POOL_ADDRESS, BUNDLE_BUYERS_JSON (see config.bundle-buy.example.json)
  DRY_RUN=true — build only (default safe)
  Live submit: DRY_RUN=false, JITO_BLOCK_ENGINE_URL, TIP_PAYER_KEYPAIR_FILE (or TIP_PAYER_SECRET_KEY)

Caveats: mainnet-oriented; max 4 buy txs + tip; later legs see stale curve — raise BUNDLE_SLIPPAGE_BPS if needed.

Docs: README.md`;

export const HELP_EXAMPLE_BUILD = `
Offline smoke test: random keypairs, builds transactions, does not sign or send.

  npm run example:build
  npm run example:build -- --help

Optional: RPC_URL (defaults to devnet public RPC)

Docs: README.md`;
