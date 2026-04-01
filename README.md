# Meteora DBC bundler

**Production-minded TypeScript tooling for [Meteora Dynamic Bonding Curve (DBC)](https://docs.meteora.ag/) on Solana** — multi-instruction launches, post-launch sells, and optional **Jito** multi-wallet buy bundles with a shared blockhash.

---

## Who this is for

Teams and solo operators who already work with Solana (keypairs, RPC, commitment, slippage) and want **repeatable, inspectable flows** around DBC instead of hand-rolling every transaction from the raw SDK.

---

## Why use this (vs. calling the SDK only)

| Capability | What you get |
|------------|----------------|
| **Bundled launch paths** | Pre-composed transactions for config + pool and optional **first buy**, including a **two-step** split when one transaction is too large or you want clearer separation. |
| **Operational safety** | **`DRY_RUN`** builds transactions and prints signers / instruction counts — verify before you spend SOL. |
| **Configuration you can audit** | **`.env` + optional JSON** (`DBC_CONFIG_JSON`): same settings checked into CI templates or internal runbooks; env always wins over JSON for overrides. |
| **Sell ergonomics** | One command to sell **entire base balance** (ATA) or a **partial** amount — no manual balance math in scripts. |
| **Jito-ready bundles** | Several wallets buying in **one bundle**: Versioned transactions, **one blockhash**, tip tx wired for `jito-ts` (with documented curve / slippage caveats). |
| **Devnet velocity** | Scripts to **generate keys**, scaffold **`.env`**, and **fund** the payer (including a Windows-friendly force regen). |
| **Library surface** | Import **`createDbcClient`**, builders, and Jito helpers from `src/index.ts` after `npm run build` — use as a thin layer in your own automation. |

This repository is **not** a hosted service or audited custody product. You remain responsible for key handling, simulation, and mainnet parameters.

---

## Requirements

- **Node.js 20+** (recommended)
- **npm** (or compatible package manager)

---

## Install

```bash
npm install
cp .env.example .env
```

Never commit `.env`, raw secrets, or the `keys/` directory.

---

## First run (about two minutes)

1. **Devnet keys + env**  
   `npm run devnet:setup`  
   If `keys/` already exists: `npm run devnet:setup:force`

2. **Fund the payer**  
   `npm run devnet:fund`

3. **Optional** — point at the sample JSON: in `.env` set `DBC_CONFIG_JSON=./config.devnet.json`

4. **Inspect a launch without sending**  
   `npm run launch`  
   With `DRY_RUN=true` (default in `.env.example`) you only build and log.

5. **CLI reference** (any command):  
   `npm run launch -- --help`  
   Same pattern: `npm run sell -- --help`, `npm run bundle:buy -- --help`

---

## Commands (npm scripts)

| Command | When to use it |
|---------|----------------|
| `npm run launch` | Create DBC config/pool (and optional first buy) from `.env` / JSON |
| `npm run sell` | Exit base → quote on an existing pool |
| `npm run bundle:buy` | Multi-wallet buys in one Jito bundle (build by default; submit when `DRY_RUN=false`) |
| `npm run example:build` | Offline smoke test (random keypairs, no broadcast) |
| `npm run devnet:setup` / `devnet:setup:force` | Generate `keys/` + `.env` for devnet |
| `npm run devnet:fund` | Devnet SOL to payer from `.env` |
| `npm run build` | Compile `src/` → `dist/` (`tsc`) |

---

## Configuration overview

### Launch (`npm run launch`)

- Variables are documented inline in **`.env.example`** (search for `LAUNCH_MODE`, `FIRST_BUY_`, keypair files).
- **`DBC_CONFIG_JSON`** (or `CONFIG_JSON_PATH`): optional shared JSON; **environment overrides JSON** for the same keys.
- **`LAUNCH_MODE`**
  - `config_and_pool` — single transaction: config + pool (no first buy on this path).
  - `two_step_first_buy` — config transaction, then pool + optional first buy.
  - `pool_first_buy` — pool + first buy using **`EXISTING_CONFIG`** already on-chain.

### Sell (`npm run sell`)

- **`DBC_POOL_ADDRESS`** (alias `POOL_ADDRESS`), payer keypair, **`RPC_URL`**.
- Omit **`SELL_BASE_AMOUNT`** or set `all` → sell **full** base ATA balance; set a positive number for a partial sell.

### Jito (`npm run bundle:buy`)

- **`BUNDLE_BUYERS_JSON`**: array of buyers — see **`config.bundle-buy.example.json`**.
- Live submit: **`DRY_RUN=false`**, **`JITO_BLOCK_ENGINE_URL`**, tip payer keypair.

**Operational notes**

- Jito is **mainnet-oriented**; devnet engines may differ or be unavailable.
- Legs are priced from **pre-bundle** pool state; later txs can fail slippage after the curve moves — increase **`BUNDLE_SLIPPAGE_BPS`** or simulate.
- Hard limit: **4 buy transactions + 1 tip** per bundle (5 packets).

---

## Repository layout

| Path | Role |
|------|------|
| `src/bundler.ts` | DBC client wiring, transaction builders, send helpers |
| `src/curve-preset.ts` | Example curve parameters |
| `src/constants.ts` | e.g. wrapped SOL mint |
| `src/config/` | Keypair loading, `loadLaunchConfig` |
| `src/jito/` | Versioned conversion, multi-buy bundle, buyer JSON loader |
| `src/utils/` | Shared helpers (`envBool`, signer dedupe) |
| `src/cli/` | CLIs + shared `--help` |
| `scripts/` | Devnet setup and funding |

Public API: **`src/index.ts`** → **`dist/`** after build.

---

## Programmatic use

After `npm run build` (or `npm link` in a monorepo), import from the package name in **`package.json`**:

```ts
import {
  createDbcClient,
  buildBuyQuoteForBaseTx,
  loadBundleBuyersFromJson,
  buildMultiWalletBuyBundleVersionedTxs,
} from 'meteora-dbc-bundler';
```

For a fork or vendored copy, pin the same **`@meteora-ag/dynamic-bonding-curve-sdk`** version as this repo.

---

## Security

- Treat **`.env` and `keys/`** like production secrets; they are **`.gitignore`d** by default.
- Prefer **keypair files** with strict permissions over long-lived secrets in environment variables on shared machines.
- Read current Meteora and Solana documentation for program IDs, fees, and migration before mainnet use.

---

## License

ISC — see `package.json`.
