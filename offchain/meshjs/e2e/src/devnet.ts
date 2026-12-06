/**
 * Helpers for driving a local Yaci DevKit devnet from the e2e tests.
 *
 * The test harness that stands in for "a developer with a wallet and a provider".
 * Configuration comes from env so the same tests run locally and in CI:
 *   - YACI_STORE_URL  (default http://localhost:8080/api/v1/)
 *   - YACI_ADMIN_URL  (default http://localhost:10000)
 */

import { registerWithdrawalScript } from "@contracts-library/meshjs";
import {
  certificate,
  customNetwork,
  deserializeAddress,
  MeshTxBuilder,
  MeshWallet,
  type PlutusScript,
  pubKeyAddress,
  type SlotConfig,
  serializeAddressObj,
  serializeRewardAddress,
  TxBuilder,
  type UTxO,
  YaciProvider,
} from "@meshsdk/core";
import { Serialization } from "@meshsdk/core-cst";

export type { YaciProvider };

// `INDEXER_URL` is the convention used by the shared devnet lifecycle script.
export const STORE_URL =
  process.env.YACI_STORE_URL ??
  process.env.INDEXER_URL ??
  "http://localhost:8080/api/v1/";
export const ADMIN_URL = process.env.YACI_ADMIN_URL ?? "http://localhost:10000";

export const NETWORK_ID = 0;

/**
 * Validity window for settings propose transactions in the e2e suites. The
 * settings delay counts from the end of this window, so it is kept short (the
 * library default is 10 minutes); a fresh transaction lands well within it.
 */
export const PROPOSE_TTL_MS = 10_000;

/** Pull the most informative message out of an error (axios bodies, etc.). */
function describeError(err: unknown): string {
  const e = err as
    | {
        response?: { data?: unknown };
        message?: unknown;
      }
    | string;
  if (typeof e === "string") return e;
  if (e?.response?.data !== undefined) {
    const data = e.response.data;
    return typeof data === "string" ? data : JSON.stringify(data);
  }
  if (e?.message !== undefined) return String(e.message);
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}

/** The yaci store's `Utxo` shape accepted by `utils/txs/evaluate/utxos`. */
interface StoreUtxo {
  tx_hash: string;
  output_index: number;
  address: string;
  amount: Array<{
    unit: string;
    quantity: number;
    policy_id: string | null;
    asset_name: string;
  }>;
  inline_datum?: string;
  data_hash?: string;
}

/** Convert a MeshJS `UTxO` into the yaci store's `Utxo` JSON shape. */
function toStoreUtxo(utxo: UTxO): StoreUtxo {
  const out: Record<string, unknown> = {
    tx_hash: utxo.input.txHash,
    output_index: utxo.input.outputIndex,
    address: utxo.output.address,
    amount: (utxo.output.amount ?? []).map((a) => ({
      unit: a.unit,
      policy_id: (a as unknown as { policyId?: string }).policyId ?? null,
      asset_name:
        (a as unknown as { assetName?: string }).assetName ??
        (a.unit === "lovelace" ? "lovelace" : a.unit.slice(56)),
      quantity: Number(a.quantity),
    })),
  };
  if (utxo.output.plutusData !== undefined) {
    out.inline_datum = String(utxo.output.plutusData);
  }
  return out as unknown as StoreUtxo;
}

/**
 * Resolve the inputs a transaction references back into full UTxOs (with their
 * on-chain values and inline datums) so the evaluator sees the correct script
 * context.
 */
async function resolveInputUtxos(
  txHex: string,
  provider: YaciProvider,
): Promise<StoreUtxo[]> {
  const tx = Serialization.Transaction.fromCbor(txHex);
  const inputs = tx.body().inputs();
  const resolved: StoreUtxo[] = [];
  for (const input of inputs.values()) {
    const { txId, index } = input.toCore();
    const utxos = await provider.fetchUTxOs(txId);
    const utxo = utxos.find((u) => u.input.outputIndex === index);
    if (utxo) resolved.push(toStoreUtxo(utxo));
  }
  return resolved;
}

export function makeProvider(): YaciProvider {
  const provider = new YaciProvider(STORE_URL, ADMIN_URL);
  // YaciProvider surfaces ledger rejections as terse axios errors; rethrow with
  // the response body so the actual reason (script failure, validity interval,
  // value mismatch, ...) appears in the test output instead of "status code 400".
  const patch = provider as unknown as Record<
    string,
    (...args: unknown[]) => Promise<unknown>
  >;

  // `YaciProvider.evaluateTx` posts to `utils/txs/evaluate`, which resolves
  // input UTxOs from the store's own index and gets their values wrong for
  // scripts that read `self.inputs`. Post to the UTxO-aware variant instead,
  // resolving each referenced input back to its on-chain UTxO first.
  patch.evaluateTx = async (...args: unknown[]) => {
    try {
      const txHex = args[0] as string;
      const additionalUtxoSet = await resolveInputUtxos(txHex, provider);

      const res = await fetch(`${STORE_URL}utils/txs/evaluate/utxos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cbor: txHex, additionalUtxoSet }),
      });
      const data = (await res.json()) as {
        result?: {
          EvaluationResult?: Record<string, { memory: number; steps: number }>;
        };
      };
      const evaluationResult = data.result?.EvaluationResult;
      if (res.ok && evaluationResult) {
        const tagMap: Record<string, string> = {
          spend: "SPEND",
          mint: "MINT",
          certificate: "CERT",
          publish: "CERT",
          reward: "REWARD",
          // Ogmios 6 names withdrawals `withdraw`. Mesh v1 kept its default
          // budget for a redeemer missing from the result; v2 rejects it.
          withdraw: "REWARD",
          vote: "VOTE",
          propose: "PROPOSE",
        };
        return Object.keys(evaluationResult).map((key) => {
          const [tagKey, index] = key.split(":");
          const { memory, steps } = evaluationResult[key];
          const tag = tagMap[tagKey];
          if (!tag) throw new Error(`unknown redeemer purpose ${tagKey}`);
          return {
            tag,
            index: Number(index),
            budget: { mem: memory, steps },
          };
        });
      }
      throw new Error(JSON.stringify(data));
    } catch (err) {
      throw new Error(`evaluateTx rejected: ${describeError(err)}`);
    }
  };

  // YaciProvider does not implement cost models (it throws "Method not
  // implemented"), and MeshJS's built-in defaults are the previous protocol
  // era's: pinning them makes the script-data hash fail with
  // `ScriptIntegrityHashMismatch` once the devnet runs a newer node (Yaci 0.12
  // / node 11 / PV11). Fetch the live devnet params instead, as
  // `BlockfrostProvider.fetchCostModels` does, so the hash always matches.
  patch.fetchCostModels = fetchCostModels;

  // YaciProvider.submitTx only accepts HTTP 202; Yaci Store 2.0.7 answers 200
  // with the tx hash as the body, so submit directly and accept any 2xx.
  patch.submitTx = async (...args: unknown[]) => {
    const txHex = args[0] as string;
    try {
      const res = await fetch(`${STORE_URL}tx/submit`, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: txHex,
      });
      const body = await res.text();
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${body}`);
      }
      try {
        return JSON.parse(body) as string;
      } catch {
        return body;
      }
    } catch (err) {
      throw new Error(`submitTx rejected: ${describeError(err)}`);
    }
  };

  return provider;
}

/**
 * The devnet's Plutus cost models, as `[PlutusV1, PlutusV2, PlutusV3]` flat
 * lists. Cached: every provider instance and builder shares one fetch.
 */
let costModels: Promise<[number[], number[], number[]]> | null = null;
function fetchCostModels(): Promise<[number[], number[], number[]]> {
  costModels ??= (async () => {
    const res = await fetch(`${STORE_URL}epochs/latest/parameters`);
    if (!res.ok) {
      throw new Error(`fetchCostModels: HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      cost_models_raw?: {
        PlutusV1: number[];
        PlutusV2: number[];
        PlutusV3: number[];
      };
      cost_models?: Record<string, Record<string, number>>;
    };
    const raw = data.cost_models_raw;
    if (raw?.PlutusV1 && raw.PlutusV2 && raw.PlutusV3) {
      return [raw.PlutusV1, raw.PlutusV2, raw.PlutusV3];
    }
    const models = data.cost_models;
    if (!models?.PlutusV1 || !models.PlutusV2 || !models.PlutusV3) {
      throw new Error("fetchCostModels: devnet params carry no cost models");
    }
    const toList = (model: Record<string, number>) =>
      Object.entries(model)
        .sort(([a], [b]) => Number(a) - Number(b))
        .map(([, value]) => value);
    return [
      toList(models.PlutusV1),
      toList(models.PlutusV2),
      toList(models.PlutusV3),
    ];
  })();
  return costModels;
}

export function newTxBuilder(provider: YaciProvider): MeshTxBuilder {
  const builder = new MeshTxBuilder({
    fetcher: provider,
    submitter: provider,
    evaluator: provider,
  });
  return builder;
}

/**
 * A builder without an evaluator, for the CIP-113 real-core suite: the Yaci
 * evaluate endpoint cannot resolve freshly-created inline-datum inputs (and
 * the provider's additional-UTxO mapping drops datums), so those builders
 * declare explicit per-redeemer budgets instead (`@contracts-library/meshjs` `EX_UNITS`).
 */
export function newTxBuilderManualExUnits(
  provider: YaciProvider,
): MeshTxBuilder {
  const builder = new MeshTxBuilder({
    fetcher: provider,
    submitter: provider,
    // Mesh v2 evaluates locally when no evaluator is given; `null` keeps the
    // declared budgets.
    evaluator: null,
  });
  return builder;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Is the devnet reachable? Used to skip the suite when no devnet is running.
 * Logs the reason on failure so a skip is never silent.
 */
export async function devnetReachable(): Promise<boolean> {
  const url = `${STORE_URL}blocks/latest`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (res.ok) return true;
    console.warn(`[e2e] devnet probe ${url} returned HTTP ${res.status}`);
    return false;
  } catch (err) {
    console.warn(
      `[e2e] devnet not reachable at ${url}: ${(err as Error).message}`,
    );
    return false;
  }
}

/**
 * Probed once at module import so every suite shares a single reachability
 * check (and its warning) instead of five.
 */
export const REACHABLE = await devnetReachable();
if (!REACHABLE) {
  console.warn(
    `[e2e] Skipping all e2e tests: no Yaci devnet at ${STORE_URL}. ` +
      `Run \`npm run test:devnet\` (or start one and set INDEXER_URL / YACI_STORE_URL).`,
  );
}

interface Tip {
  slot: number;
  /** POSIX seconds (Blockfrost-compatible). */
  time: number;
}

async function chainTip(): Promise<Tip> {
  const res = await fetch(`${STORE_URL}blocks/latest`);
  if (!res.ok) throw new Error(`blocks/latest failed: ${res.status}`);
  const b = (await res.json()) as Tip;
  return { slot: b.slot, time: b.time };
}

/** Current devnet wall-clock, in POSIX milliseconds. */
export async function chainNowMs(): Promise<number> {
  return (await chainTip()).time * 1000;
}

/**
 * Slot config for the devnet, so the library's time→slot conversion matches
 * this chain. Yaci's default devnet uses 1s slots starting at its genesis.
 */
export async function devnetSlotConfig(): Promise<SlotConfig> {
  const tip = await chainTip();
  const slotLength = 1000;
  return {
    zeroTime: tip.time * 1000 - tip.slot * slotLength,
    zeroSlot: 0,
    slotLength,
    startEpoch: 0,
    epochLength: 432000,
  };
}

/** Poll until the devnet's wall-clock reaches `targetMs`. */
export async function waitUntilChainTimeMs(
  targetMs: number,
  timeoutMs = 90_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await chainNowMs()) >= targetMs) return;
    await sleep(1000);
  }
  throw new Error(
    `devnet did not reach time ${targetMs} within ${timeoutMs}ms`,
  );
}

/**
 * Wait for a submitted transaction to land on-chain by polling for its outputs.
 *
 * We deliberately avoid `provider.onTxConfirmed`: it only fires once the tx's
 * block has `confirmations > 0`, but on a quiet devnet that block is usually the
 * tip, so the count stays 0 and it never fires. A tx whose outputs are queryable
 * is in a block, which is all we need before spending them.
 */
export async function waitForTx(
  provider: YaciProvider,
  txHash: string,
  timeoutMs = 90_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const outs = await provider.fetchUTxOs(txHash);
      if (outs.length > 0) return;
    } catch {
      // not indexed yet
    }
    await sleep(2000);
  }
  throw new Error(`tx ${txHash} not on-chain within ${timeoutMs}ms`);
}

export interface Account {
  wallet: MeshWallet;
  address: string;
  /** Payment key hash, for use as a `key` credential in a datum. */
  keyHash: string;
  /**
   * The enterprise (no-stake) address for the same payment key. The
   * issuer-triggered coupon/principal outputs must be plain enterprise
   * outputs, so they land here rather than on the wallet's base address.
   */
  enterpriseAddress: string;
}

/** Create a fresh wallet, fund it with the given ada topups, and wait for funds. */
export async function fundedAccount(
  provider: YaciProvider,
  adaTopups: number[] = [10_000, 10_000],
): Promise<Account> {
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: MeshWallet.brew() as string[] },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  for (const amount of adaTopups) {
    // The faucet intermittently answers 500 "Topup failed" once a suite has
    // hit it many times; retry briefly before giving up.
    for (let attempt = 1; ; attempt++) {
      try {
        await provider.addressTopup(address, String(amount));
        break;
      } catch (err) {
        if (attempt >= 5) throw err;
        console.warn(
          `[devnet] topup failed (attempt ${attempt}), retrying:`,
          describeError(err).slice(0, 120),
        );
        await sleep(1_500 * attempt);
      }
    }
  }
  await waitForUtxoCount(provider, address, adaTopups.length);
  const { pubKeyHash } = deserializeAddress(address);
  const enterpriseAddress = serializeAddressObj(
    pubKeyAddress(pubKeyHash),
    NETWORK_ID,
  );
  return { wallet, address, keyHash: pubKeyHash, enterpriseAddress };
}

async function waitForUtxoCount(
  provider: YaciProvider,
  address: string,
  atLeast: number,
  timeoutMs = 60_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const utxos = await provider.fetchAddressUTxOs(address);
    if (utxos.length >= atLeast) return;
    await sleep(1000);
  }
  throw new Error(`address ${address} never reached ${atLeast} UTxOs`);
}

/** The single output of `txHash` that sits at `scriptAddress`. */
export async function scriptOutputOf(
  provider: YaciProvider,
  txHash: string,
  scriptAddress: string,
): Promise<UTxO> {
  const outs = await provider.fetchUTxOs(txHash);
  const found = outs.find((u) => u.output.address === scriptAddress);
  if (!found)
    throw new Error(`no script output at ${scriptAddress} in ${txHash}`);
  return found;
}

/**
 * Extract the lovelace quantity from a UTxO.
 */
export function lovelaceOf(utxo: UTxO): bigint {
  const a = utxo.output.amount.find((x) => x.unit === "lovelace");
  return BigInt(a?.quantity ?? "0");
}

/**
 * Convenience: get the first collateral UTxO from an account.
 */
export async function collateralOf(account: Account): Promise<UTxO> {
  return (await account.wallet.getCollateral())[0];
}

/**
 * Sign a transaction with the account's wallet and submit it via the wallet
 * (not the provider). Returns the tx hash.
 */
export async function signAndSubmit(
  account: Account,
  tx: string,
): Promise<string> {
  return account.wallet.submitTx(await account.wallet.signTx(tx, true));
}

/**
 * Register a (script) stake credential so its reward account exists and a
 * withdraw-0 against it is permitted by the ledger. Uses the legacy
 * `stake_registration` certificate (tag 0), which needs no script approval,
 * so it works even for the reject-withdraw fixture. Mesh's `MeshTxBuilder`
 * only emits the Conway `reg_cert`, so this builds with `TxBuilder`.
 *
 * `utxos` limits what the payer may spend (defaults to all of its UTxOs).
 */
export async function registerStakeCredential(
  provider: YaciProvider,
  payer: Account,
  scriptHash: string,
  utxos?: UTxO[],
): Promise<void> {
  const slots = await devnetSlotConfig();
  const builder = new TxBuilder({
    network: customNetwork({
      networkId: NETWORK_ID,
      systemStart: slots.zeroTime,
      slotLengthMs: slots.slotLength,
      epochLength: slots.epochLength,
    }),
    provider,
    evaluator: null,
  });
  const { tx } = await builder.build(
    certificate.legacyStakeRegistration({
      stake: serializeRewardAddress(scriptHash, true, NETWORK_ID),
    }),
    {
      payer: {
        changeAddress: payer.address,
        utxos: utxos ?? (await payer.wallet.getUtxos()),
      },
    },
  );
  const hash = await payer.wallet.submitTx(await payer.wallet.signTx(tx, true));
  await waitForTx(provider, hash);
}

/**
 * Register a script's stake credential with the Conway `reg_cert`, which runs
 * the script's `publish` handler (unlike `registerStakeCredential`, whose
 * legacy certificate needs no script approval).
 */
export async function registerScriptStakeCredential(
  provider: YaciProvider,
  payer: Account,
  script: PlutusScript,
): Promise<void> {
  const builder = newTxBuilder(provider);
  registerWithdrawalScript(builder, script, NETWORK_ID);
  const collateral = await collateralOf(payer);
  const tx = await builder
    .txInCollateral(
      collateral.input.txHash,
      collateral.input.outputIndex,
      collateral.output.amount,
      collateral.output.address,
    )
    .changeAddress(payer.address)
    .selectUtxosFrom(await payer.wallet.getUtxos())
    .complete();
  await waitForTx(provider, await signAndSubmit(payer, tx));
}

/**
 * The collateral → change → select → sign → submit tail the "raw attack" txs
 * share: builders wire the malicious body themselves and close the same way.
 */
export async function finishRawTx(
  provider: YaciProvider,
  txBuilder: MeshTxBuilder,
  signer: Account,
): Promise<string> {
  const col = await collateralOf(signer);
  const unsigned = await txBuilder
    .txInCollateral(
      col.input.txHash,
      col.input.outputIndex,
      col.output.amount,
      col.output.address,
    )
    .changeAddress(signer.address)
    .selectUtxosFrom(await signer.wallet.getUtxos())
    .complete();
  return provider.submitTx(await signer.wallet.signTx(unsigned, true));
}
