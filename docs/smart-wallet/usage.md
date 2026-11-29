# Smart Wallet — Usage Guide

How to deploy, operate, and consume a **smart wallet**: a single UTxO holding
funds behind a *configurable* set of spending restrictions. The wallet is a
multivalidator — a one-shot minting policy that creates its identifying NFT,
plus a spending script — with a fixed **base M-of-N signature floor** and two
lists of **delegated withdrawal scripts**: `spenders` (run on every spend) and
`depositors` (run on every deposit, validating what may be added).

The wallet UTxO is uniquely identified by a one-shot **wallet NFT** minted
under the script's own policy. Its inline datum carries two maps, each mapping
a script hash → that script's own `Data`: `spenders` (spend restrictions and
mutable state) and `depositors` (deposit validation). The `admin` that creates,
reconfigures, and closes the wallet is a **compile-time parameter**; the M-of-N
`members`/`threshold` are read at runtime from a settings UTxO (the reference's
config source — see
[Prerequisite: a settings instance](#prerequisite-a-settings-instance)), so
they can change without redeploying the wallet.

> **Source of truth.** Behavior, threat model, and invariants are specified in
> [`spec.md`](spec.md) (status: *Draft, first version*).
> This guide only covers day-to-day usage.

| Part | Where |
| --- | --- |
| On-chain validator | [`onchain/validators/smart_wallet/`](../../onchain/validators/smart_wallet/) (+ composable predicates in [`onchain/lib/smart_wallet/`](../../onchain/lib/smart_wallet/)) |
| MeshJS builders | [`offchain/meshjs/lib/src/smart_wallet/`](../../offchain/meshjs/lib/src/smart_wallet/) |
| Tx3 protocol + client | [`offchain/tx3/smart_wallet/`](../../offchain/tx3/smart_wallet/) |
| Compiled blueprint | [`onchain/plutus.json`](../../onchain/plutus.json) |

## Contents

- [Lifecycle](#lifecycle)
- [Roles](#roles)
- [Prerequisite: a settings instance](#prerequisite-a-settings-instance)
- [Deploying a wallet](#deploying-a-wallet)
- [Off-chain usage: MeshJS builders](#off-chain-usage-meshjs-builders)
- [Delegated withdrawal scripts](#delegated-withdrawal-scripts)
- [Off-chain usage: Tx3 client](#off-chain-usage-tx3-client)
- [Gotchas and safety notes](#gotchas-and-safety-notes)
- [Where to go next](#where-to-go-next)

## Lifecycle

A wallet is a single UTxO; every action spends and recreates it (or destroys
it). Only `Close` is terminal:

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Active: mint (admin)<br/>mints the wallet NFT
    Active --> Active: deposit (depositors)<br/>adds funds, spenders preserved
    Active --> Active: spend (M-of-N + spenders)<br/>pays out, keeps the NFT
    Active --> Active: updatePermissions (admin)<br/>rewrites spenders / depositors
    Active --> [*]: close (admin)<br/>burns the NFT
```

- **mint** — the admin spends the parameterized `seed_utxo` and mints exactly
  one wallet NFT under the script's own policy, into a fresh wallet UTxO. Every
  script in the initial `spenders` and `depositors` maps must be *registered* in
  the same transaction (see
  [withdrawal scripts](#delegated-withdrawal-scripts)).
- **deposit** — every script in `depositors` must be invoked as a withdraw-0 and
  approve; with an empty map, deposits are open. The continuation keeps
  `spenders` and the `depositors` keys identical and its value must be a
  superset of the input's, so a deposit can never spend or reconfigure. The
  `spenders` scripts do **not** run.
- **spend** — pays out. At least `threshold` of `members` must sign, every
  script in `spenders` must be invoked as a withdraw-0 and approve, and the
  wallet must survive: an NFT-bearing continuation with `depositors` unchanged,
  the `spenders` key set fixed, and no value gained. A partial spend keeps the
  NFT in a change output at the wallet address. Any other output at the wallet
  address without the NFT is rejected by `Spend`, because it could never be
  spent again.
- **updatePermissions** — the admin rewrites `spenders` and/or `depositors` in
  place: same address, every non-ADA asset exactly unchanged, inline datum with
  the new config. ADA may only increase, as an explicit top-up exception. Like
  `Spend`, no other output at the wallet address without the NFT is accepted.
- **close** — the admin spends the wallet UTxO, releases the remaining funds,
  burns the NFT, and unregisters every delegated script. Closing is
  irreversible: the seed nonce is spent, so the wallet can never be relaunched
  at this script address.

## Roles

| Role | Credential | Powers |
| --- | --- | --- |
| **Admin** | `admin` (script parameter) | Mint, `UpdatePermissions`, `Close` |
| **Deposit scripts** | keys of `depositors` (datum field) | Validate and approve every `Deposit` |
| **Members** | `members`/`threshold` (settings UTxO) | Sign a `Spend` |
| **Spender scripts** | keys of `spenders` (datum field) | Run and approve on every `Spend` |

`admin` is a pluggable `Credential`: a key (required signer) or a script
(invoked via a withdraw-0 reward withdrawal). A script admin must implement a
`withdraw` handler; a multisig or DAO authorizer can fill the role, but the
reference `smart_wallet` validator is spend/mint-only and cannot administer
another wallet — see
[offchain/meshjs/lib/src/authorization.ts](../../offchain/meshjs/lib/src/authorization.ts)
and ARCHITECTURE.md §3. Deposits have no dedicated credential: the
`depositors` scripts are the only gate (a key check is itself a deposit
script), and an empty map leaves deposits open. Members are **verification key
hashes** today (see [gotchas](#gotchas-and-safety-notes)).

## Prerequisite: a settings instance

The reference validator reads its base M-of-N config from the settings
protocol's opaque `current` datum. Deploying it as-is therefore needs a live
settings instance (see the
[settings usage guide](../settings/usage.md)) whose `current` is:

```ts
import {
  walletConfigToData,
  type SettingsDatum,
  type WalletConfig,
} from "@contracts-library/meshjs";

const walletConfig: WalletConfig = {
  members: [memberAKeyHash, memberBKeyHash],  // verification key hashes (hex)
  threshold: 2,                               // at least 2 of them must sign
};

// Stored as the settings UTxO's `current`:
const settingsDatum: SettingsDatum = {
  current: walletConfigToData(walletConfig),
  next: null,
  nextApply: null,
};
```

Launch the settings instance with `buildLaunchTx` (see the
[settings guide](../settings/usage.md#2-launch)); its NFT is located by
`settingsPolicy` / `settingsTokenName` at spend time via reference input. Only
`Spend` reads the config — `Deposit`, `UpdatePermissions`, and `Close` do not
require the settings UTxO. Changing members/threshold through the settings
protocol takes effect for the next spend immediately (no snapshot). A
malformed or missing `current` halts spending until fixed. `members` is treated
as a set (duplicates count once) and the threshold must satisfy
`0 < threshold <= distinct member count`. The `spenders` and `depositors` maps
must have unique keys.

The settings instance is the **reference configuration source, not a fixed
part of the mechanism**. The floor itself is a pure predicate
(`members_signed` in
[`onchain/lib/smart_wallet/checks.ak`](../../onchain/lib/smart_wallet/checks.ak))
over `(members, threshold, extra_signatories)`; the reference `Spend` branch
just happens to read the first two from a settings UTxO. If you embed the
predicates in your own validator (or fork the reference), source the config
however you need — compile-time parameters, another on-chain config, an
oracle — and the rest of the wallet semantics stay unchanged (see
[`design.typ`](design.typ)).

## Deploying a wallet

The validator is parameterized at deployment; these parameters are baked into
the script hash, which is both the wallet NFT's policy id and the payment
credential of the wallet address (the address has **no staking credential**):

| Parameter | Meaning |
| --- | --- |
| `seedUtxo` | One-shot mint nonce: the mint transaction must spend it |
| `settingsPolicy` | Settings script hash (= settings NFT policy id) |
| `settingsTokenName` | Settings NFT asset name (hex) |
| `walletTokenName` | Asset name of the wallet's identifying NFT (hex) |
| `admin` | `Credential` allowed to mint, update config, and close |

```ts
import {
  smartWalletScript,
  smartWalletScriptAddress,
  SETTINGS_TOKEN_NAME,
  type WalletParams,
} from "@contracts-library/meshjs";
import { resolveScriptHash } from "@meshsdk/core";

const WALLET_TOKEN_NAME = "57414c4c4554"; // hex "WALLET"

const params: WalletParams = {
  seedUtxo: walletSeed.input,                 // the one-shot seed (TxInput)
  settingsPolicy: resolveScriptHash(settings.code, settings.version),
  settingsTokenName: SETTINGS_TOKEN_NAME,     // "73657474696e6773"
  walletTokenName: WALLET_TOKEN_NAME,
  admin: { kind: "key", hash: adminKeyHash },
};

const script = smartWalletScript(params);
const scriptAddr = smartWalletScriptAddress(script, networkId);
const walletHash = resolveScriptHash(script.code, script.version); // NFT policy id
```

Each distinct `seedUtxo` yields a distinct script hash, so one script address
hosts at most one wallet (one-shot mint). Deploy several wallets by
parameterizing with different seeds.

## Off-chain usage: MeshJS builders

The MeshJS builders are the primary developer-facing API. Install:

```sh
npm install @contracts-library/meshjs @meshsdk/core
```

### 1. Mint (create the wallet)

Mints the NFT, spends the seed, and writes the initial datum. The builder adds
the admin as a required signer (key credential) and registers every script in
the initial `spenders` and `depositors` maps:

```ts
import {
  buildWalletMintTx,
  type WalletDatum,
} from "@contracts-library/meshjs";

const datum: WalletDatum = {
  spenders: [],                            // spend restrictions (or initial scripts)
  depositors: [],                          // deposit validation (empty = deposits open)
};

await buildWalletMintTx({
  txBuilder,
  script,
  walletTokenName: WALLET_TOKEN_NAME,
  seedUtxo: walletSeed,                       // must equal the parameterization seed
  datum,
  outputIndex: 0,                             // index of the wallet output
  utxos: adminUtxos,
  changeAddress: adminAddress,
  collateralUtxo,
  admin: { kind: "key", hash: adminKeyHash },
  registerScripts: [],                        // one per script in either map
  network: "preprod",
});
```

The wallet output carries the NFT plus at least `1.5` ADA. Fetch the resulting
NFT-bearing UTxO at `scriptAddr` — that is the wallet for every subsequent
action.

### 2. Deposit

Adds assets without spending or reconfiguring. `spenders` must be passed back
unchanged and `depositors` must keep the same keys (their `data` may advance);
every `depositors` entry must be invoked. Like `Spend`, the deposit rejects any
other output at the wallet address without the NFT — funds routed there could
never be spent again. With an empty `depositors` map,
deposits are open:

```ts
import { buildWalletDepositTx } from "@contracts-library/meshjs";

await buildWalletDepositTx({
  txBuilder,
  script,
  walletUtxo,
  datum: walletDatum,                         // spenders unchanged; depositors keys fixed
  deposit: [{ unit: "lovelace", quantity: "2000000" }],
  outputIndex: 0,
  utxos: depositorUtxos,
  changeAddress: depositorAddress,
  collateralUtxo,
  depositorScripts: [],                       // every script in `depositors`
  network: "preprod",
});
```

With an empty `depositors` map, anyone can submit a deposit, including a no-op
one or one that adds junk assets. A deposit consumes the wallet UTxO, so it can
invalidate concurrent `Spend`, `UpdatePermissions` or `Close` transactions, and
owners can remove unwanted assets in a later `Spend`. This is an accepted
denial-of-service surface.

### 3. Spend

Pays out from the wallet. The builder adds each member in `signers` as a
required signer, invokes each `spenderScripts` entry as a withdraw-0, and adds
the settings UTxO as a reference input:

```ts
import { buildWalletSpendTx } from "@contracts-library/meshjs";

await buildWalletSpendTx({
  txBuilder,
  script,
  walletUtxo,
  settingsUtxo,                               // reference input carrying WalletConfig
  datum: walletDatum,                         // continuation datum (advance spender state)
  payoutAddress,
  payoutAmount: [{ unit: "lovelace", quantity: "3000000" }],
  changeAmount,                               // remaining wallet value, keeps the NFT
  outputIndex: 0,
  utxos: memberUtxos,
  changeAddress,
  collateralUtxo,
  signers: [memberAKeyHash, memberBKeyHash],  // members satisfying the M-of-N floor
  spenderScripts: [limit],                    // every script in `spenders`
  invalidBeforeSlot,                          // required by scripts that read time
  invalidHereafterSlot,                       // finite upper bound for spending_window
  network: "preprod",
});
```

`changeAmount` is yours to compute: subtract the payout from the wallet's
assets and **keep the NFT plus enough ADA for min-UTxO**. The continuation
value must be a subset of the wallet UTxO's (a spend only removes value), its
`depositors` must be identical and its `spenders` keys fixed. The on-chain
`Spend` requires that continuation, so a spend that strands the NFT is
rejected.

### 4. Update permissions

The admin rewrites `spenders` and/or `depositors`. Non-ADA assets cannot move:
the builder reuses the input's value and address by default. Pass
`topUpLovelace` to add ADA explicitly (for example to cover a larger datum);
without it, the value is preserved exactly.

```ts
import { buildWalletUpdatePermissionsTx } from "@contracts-library/meshjs";

await buildWalletUpdatePermissionsTx({
  txBuilder,
  script,
  walletUtxo,
  newDatum,                                   // new spenders and/or depositors
  outputIndex: 0,
  utxos: adminUtxos,
  changeAddress: adminAddress,
  collateralUtxo,
  admin: { kind: "key", hash: adminKeyHash },
  registerScripts: [],                        // scripts added by this update (either map)
  deregisterScripts: [],                      // scripts removed from both maps by this update
  topUpLovelace: 0n,                          // optional: add ADA; other assets stay identical
  network: "preprod",
});
```

Every script *added* must be registered here with its matching `Publish`
redeemer (`registerWithdrawalScript` supplies both); every script *removed*
from both maps must be unregistered; every script *kept* (in either map) must carry
**byte-identical** `Data`. A script's mutable state advances only through its
own `withdraw` transition on `Spend`/`Deposit`; `UpdatePermissions` cannot reset
it. To re-initialize a script, remove it in one transaction and re-add it in a
later one — doing both in the same transaction keeps the hash “kept” and
requires identical `Data`.

A hash listed in both `spenders` and `depositors` shares one stake credential.
Dropping it from only one map must **not** unregister it: leave it out of
`deregisterScripts`, since the other map still needs it, and the wallet rejects
an update that leaves any listed script unregistered.

To add it back to the map it left while the other map still lists it, pass it
in **both** `deregisterScripts` and `registerScripts`. The credential is still
registered, so the ledger only accepts the registration after an
unregistration earlier in the same transaction. The builder emits
unregistrations first, and the re-registration's `publish` validates the new
entry's `Data`.

### 5. Close

Burns the NFT and releases the remaining funds. **The admin can send all
remaining funds anywhere**; `Close` does not require member signatures or
approval from the delegated spender/depositor scripts, and it places no
restriction on the payout. Every script in the wallet's `spenders` and
`depositors` maps must be unregistered so its stake deposit is refunded:

```ts
import { buildWalletCloseTx } from "@contracts-library/meshjs";

await buildWalletCloseTx({
  txBuilder,
  script,
  walletTokenName: WALLET_TOKEN_NAME,
  walletUtxo,
  utxos: adminUtxos,
  changeAddress: adminAddress,
  collateralUtxo,
  admin: { kind: "key", hash: adminKeyHash },
  deregisterScripts: [...scriptsInWallet],    // every script in both maps
  network: "preprod",
});
```

### Script-credential authorization

To fill `admin` with a **script** credential, pass the approving script through
the `authorizer` option on every builder call that authorizes that role
(`buildWalletMintTx`, `buildWalletUpdatePermissionsTx`, `buildWalletCloseTx`).
The library verifies the hash matches the credential and wires the withdraw-0:

```ts
admin: { kind: "script", hash: daoScriptHash },
authorizer: { scriptCbor: daoScriptCbor },             // redeemer defaults to unit
// or reference-based: authorizer: { reference: utxoCarryingTheScript, scriptHash: daoScriptHash }
```

Key credentials need no `authorizer` — the builder adds the required signer.
Deposits have no credential to authorize: pass every script in the `depositors`
map via `depositorScripts` and the library invokes them as withdraw-0.

## Delegated withdrawal scripts

A delegated script is a **withdraw-0 staking script** pinned to one wallet. It
lives in the wallet datum's `spenders` map (run on every `Spend`) or
`depositors` map (run on every `Deposit`); its entry
(`spenders[scriptHash]` / `depositors[scriptHash]`) is that script's own `Data`
(mutable state for spenders; configuration or state for depositors). The same
script hash **may** appear in both maps: the core does not enforce
disjointness, and the two entries are independent (they may even carry
different `Data`). The reference validators are single-role, however, and their
`publish` handler validates only the map it reads. Listing one instance in both
maps therefore leaves one side's initial `Data` unvalidated; use separate
instances (different parameters) when a restriction is needed on both the spend
and deposit side. It participates through two handlers:

- **`publish`** — runs on `RegisterCredential` / `UnregisterCredential`
  certificates. On registration it reads its initial `Data` from the
  **NFT-bearing** wallet **output** datum and validates it, so a wallet cannot
  delegate a script without the script self-validating its starting state. The
  wallet requires the matching `Publish` redeemer (the CIP-69 script witness),
  so a bare certificate — notably a legacy registration that needs no witness —
  is not accepted. On unregistration it accepts the removal when the script is
  actually leaving the wallet, or when the same transaction registers it again
  (see re-adding below). An out-of-band unregister (which would brick the
  wallet) is rejected. It identifies the wallet UTxO by both the wallet payment
  credential and the wallet NFT, so an NFT-less decoy output at the same address
  is ignored.
- **`withdraw`** — runs as a reward withdrawal required on every `Spend`
  (spenders) or `Deposit` (depositors). A stateful spender script reads its
  current `Data` from the **NFT-bearing** wallet **input** datum, validates the
  transition, and requires the **NFT-bearing** wallet **output** datum to record
  the new state; a stateful deposit script does the same on a `Deposit`.

The reference validators are `lovelace_spending_limit`, `spending_window`,
`lovelace_spending_period_limit`, the recipient lists
(`full_recipient_allow_list` / `full_recipient_deny_list`,
`payment_staking_allow_list` / `payment_staking_deny_list`), the asset lists
(`asset_allow_list` / `asset_deny_list`, `asset_deposit_allow_list` /
`asset_deposit_deny_list`), `fee_cap` and `recipient_datum_check`. All
are parameterized by the **wallet's payment credential** and the **asset name of
its identifying NFT**, so one script instance works with exactly one wallet.
Stateless scripts use the canonical marker `data: 0`: the reference validators
reject any other value at registration and require it to remain `0` on every
spend/deposit, so it cannot be rewritten or used to bloat the datum.

### `lovelace_spending_limit`

Bounds the wallet's net ADA outflow: sums the lovelace held by the
**NFT-bearing** wallet UTxOs across inputs and outputs and requires
`input - output < bound` (strict). NFT-less outputs at the wallet address are
not wallet funds: the reference script ignores them, and the core rejects them
on a `Spend`. Its state is a trivial marker (`0`):

```ts
import {
  lovelaceSpendingLimitScript,
  type WalletDatum,
} from "@contracts-library/meshjs";
import { resolveScriptHash } from "@meshsdk/core";

const limit = lovelaceSpendingLimitScript({
  wallet: { kind: "script", hash: walletHash },
  walletTokenName: WALLET_TOKEN_NAME,         // the wallet's identifying NFT
  bound: 5_000_000,                           // net outflow must stay below 5 ADA
});
const limitHash = resolveScriptHash(limit.code, limit.version);

const datum: WalletDatum = {
  spenders: [{ scriptHash: limitHash, data: 0 }],
  depositors: [],
};
```

Mint with `registerScripts: [limit]`, spend with `spenderScripts: [limit]`,
and close with `deregisterScripts: [limit]`.

### `spending_window`

Stateful: allows at most one spend per `window` milliseconds. The state is
`SpendingWindowState { last_upper }` (POSIX ms; `0` = never spent, validated on
registration). It records the **upper bound** of the previous spend's validity
range — the latest possible execution time of that spend. Its `withdraw` handler
requires both validity bounds to be finite, the validity range to span at most
`window` milliseconds, the current **lower bound** to be at least
`last_upper + window` (or it is the first spend), and the output state to record
the current **upper bound**:

```ts
import {
  spendingWindowScript,
  spendingWindowStateToData,
} from "@contracts-library/meshjs";
import { unixTimeToEnclosingSlot } from "@meshsdk/core";

const window = spendingWindowScript({
  wallet: { kind: "script", hash: walletHash },
  walletTokenName: WALLET_TOKEN_NAME,
  window: 3_600_000,                          // one hour, in ms
});
const windowHash = resolveScriptHash(window.code, window.version);

// Initial state, at mint:
const initialDatum = {
  spenders: [{ scriptHash: windowHash, data: spendingWindowStateToData({ lastUpper: 0 }) }],
  depositors: [],
};

// On each spend, set both validity bounds and carry the upper bound in the state:
const startMs = (slot: number) =>
  slotConfig.zeroTime + (slot - slotConfig.zeroSlot) * slotConfig.slotLength;
const slot = unixTimeToEnclosingSlot(nowMs, slotConfig);
const slotUpper = slot + 100;                  // finite, comfortably in the future
const nextDatum = {
  ...initialDatum,
  spenders: [{
    scriptHash: windowHash,
    data: spendingWindowStateToData({ lastUpper: startMs(slotUpper) }),
  }],
};
// buildWalletSpendTx({ ..., datum: nextDatum,
//   invalidBeforeSlot: slot, invalidHereafterSlot: slotUpper, ... })
```

`startMs(slot)` is the slot's start in POSIX ms; the state stores the upper
bound's slot start, which the validator reads from the validity range's upper
bound. Both bounds are mandatory: a missing or infinite upper bound cannot be
stored safely, so the spend is rejected. The range may be at most `window` wide
(`(slotUpper - slot) * slotLength` ms, at most `window`), so with the `window`
above, the example's 100-slot range fits only while `slotLength` keeps it under
one hour.

### `lovelace_spending_period_limit`

Stateful: caps the wallet's cumulative lovelace outflow to `max_spend` per fixed
`interval`-millisecond period (e.g. a day or a week). Periods are `[start, end)`
buckets anchored to fixed multiples of `interval` on the POSIX-ms grid, so the
window never slips when nothing is spent early in a cycle. The state is
`SpendingPeriodState { period, acc_spend }`: `period` is the end of the charged
period (a multiple of `interval`; `0` = none) and `acc_spend` the lovelace spent
so far. The initial state is `{ period: 0, acc_spend: 0 }`, validated on
registration.

On each spend, `tx_spend` is the wallet's net lovelace outflow (`input - output`
across the NFT-bearing UTxOs at the wallet credential). Both validity bounds
must be finite and fall inside the **same**
fixed period; that `[start, end)` bucket is the charged period. If it equals the
stored period, the accumulator is checked and advanced
(`acc_spend + tx_spend <= max_spend`); if it is later, the period rolls over and
the accumulator restarts at `tx_spend`; an earlier (historical) period is
rejected. A validity interval that crosses a period boundary is rejected too, so
a member cannot claim a historical budget with a backdated lower bound.
`interval` must be positive and `max_spend` non-negative.

```ts
import {
  lovelaceSpendingPeriodLimitScript,
  spendingPeriodStateToData,
} from "@contracts-library/meshjs";
import { unixTimeToEnclosingSlot } from "@meshsdk/core";

const interval = 604_800_000; // one week, in ms
const maxSpend = 100_000_000; // 100 ADA per period
const script = lovelaceSpendingPeriodLimitScript({
  wallet: { kind: "script", hash: walletHash },
  walletTokenName: WALLET_TOKEN_NAME,
  interval,
  maxSpend,
});
const scriptHash = resolveScriptHash(script.code, script.version);

// Initial state, at mint:
const initialDatum = {
  spenders: [
    { scriptHash, data: spendingPeriodStateToData({ period: 0, accSpend: 0 }) },
  ],
  depositors: [],
};

// On each spend, set both validity bounds inside the same period and carry the
// period end in the state:
const startMs = (slot: number) =>
  slotConfig.zeroTime + (slot - slotConfig.zeroSlot) * slotConfig.slotLength;
const slot = unixTimeToEnclosingSlot(nowMs, slotConfig);
const slotUpper = slot + 100;                  // must stay in the same period
const now = startMs(slot);
const period = (Math.floor(now / interval) + 1) * interval;
const samePeriod = current.period === period;
const nextState = {
  period,
  accSpend: (samePeriod ? current.accSpend : 0) + txSpend,
};
// buildWalletSpendTx({ ..., datum: { ...initialDatum,
//   spenders: [{ scriptHash, data: spendingPeriodStateToData(nextState) }] },
//   invalidBeforeSlot: slot, invalidHereafterSlot: slotUpper, ... })
```

Pick `slotUpper` so its start time is inside the current period (or exactly at
the period's exclusive upper boundary); otherwise the spend is rejected.

> Fixed-length periods only: "one day" / "one week" / "30 days" map cleanly onto
> the grid; calendar months do not (their length varies), so they are not
> expressible this way.

### `full_recipient_allow_list` / `full_recipient_deny_list`

Match the **full recipient address** (payment *and* staking credential) of every
output whose payment credential differs from the wallet's. The checks apply to
the **whole transaction**, not just the wallet's intended payout: allow-lists
must include the transaction's change output and any other unrelated output,
and deny-lists reject the transaction if any of them is denied. Matching is on
the exact `Address` (the network id is not part of the on-chain representation);
the authenticated wallet continuation is the only exempt output — the core
rejects any other output at the wallet address, so a stray output cannot bypass
the filter. Parameterized by the wallet credential and a list of bech32
addresses. Both are stateless (`data: 0`).

Both scripts also guard against value that leaves **outside the outputs**: a
governance proposal, a treasury donation, or a deposit-taking certificate (stake
credential, register-and-delegate, DRep, or stake pool registration) moves
lovelace to a deposit that is refunded to a credential the list never sees. The
`outflowGuard` parameter picks how (each mode is a distinct script hash):

- `"noHiddenOutflows"` (the default) rejects any transaction carrying them.
  Deposit-free certificates (delegation, unregistration, DRep update, pool
  retirement) are still accepted.
- `"coveredOutflows"` accepts them as long as the outputs plus the fee hold at
  least all script-held lovelace entering the transaction: the wallet's inputs,
  any other script-locked inputs, and script reward withdrawals and DRep
  refunds. The deposit or donation must therefore be paid from a **key-held**
  input (e.g. a member's own UTxO). Other scripts, including another wallet,
  may still be in the transaction, but cannot be the ones paying. Use it to
  batch a wallet spend with proposals, registrations, or donations.

See [`spec.md`](spec.md) §8.

```ts
import { fullRecipientAllowListScript } from "@contracts-library/meshjs";

const allow = fullRecipientAllowListScript({
  wallet: { kind: "script", hash: walletHash },
  walletTokenName: WALLET_TOKEN_NAME,
  allowed: [memberBech32],                    // only these may receive funds
});
// A spend under this script must not carry proposals, a treasury donation, or
// registration certificates: they move funds outside the outputs and are
// rejected, even when another input pays for them.

const batchable = fullRecipientAllowListScript({
  wallet: { kind: "script", hash: walletHash },
  walletTokenName: WALLET_TOKEN_NAME,
  allowed: [memberBech32],
  outflowGuard: "coveredOutflows",
});
// Same list, but a spend may carry those actions when a key-held input pays
// for them: outputs + fee must cover all script-held lovelace coming in.
const allowHash = resolveScriptHash(allow.code, allow.version);
// datum: { spenders: [{ scriptHash: allowHash, data: 0 }], depositors: [] }
```

`full_recipient_deny_list` is identical with `denied: string[]`.

### `payment_staking_allow_list` / `payment_staking_deny_list`

Match the recipient's **payment credential** and **staking credential**
independently. For every output whose payment credential differs from the
wallet's — the whole transaction, including change — the allow list requires a
listed payment credential *and* a listed inline staking credential; the deny
list requires neither a listed payment nor a listed staking credential. An empty
list leaves its dimension unrestricted; with a non-empty `allowedStakings`, an
output without an inline staking credential is rejected. Credentials use the
library's `Credential` shape. Like the full-address lists, both reject
transactions that move value outside the outputs (proposals, treasury
donations, deposit-taking certificates), or with
`outflowGuard: "coveredOutflows"` accept them when key-held inputs fund them.

```ts
import {
  paymentStakingAllowListScript,
  paymentStakingDenyListScript,
} from "@contracts-library/meshjs";

const allow = paymentStakingAllowListScript({
  wallet: { kind: "script", hash: walletHash },
  walletTokenName: WALLET_TOKEN_NAME,
  allowedPayments: [{ kind: "key", hash: paymentKeyHash }],
  allowedStakings: [{ kind: "key", hash: stakeKeyHash }],
});
const deny = paymentStakingDenyListScript({
  wallet: { kind: "script", hash: walletHash },
  walletTokenName: WALLET_TOKEN_NAME,
  deniedPayments: [{ kind: "key", hash: paymentKeyHash }],
  deniedStakings: [],
});
```

### `asset_allow_list` / `asset_deny_list`

Constrain the **asset classes that move**. The on-chain diff compares the
summed values of the **NFT-bearing** wallet UTxOs and flags every class whose
quantity changed; the magnitude is ignored (partial moves are still caught), ADA
is ignored, and the wallet NFT is unchanged so it is never flagged. NFT-less
outputs at the wallet address are not wallet funds and are ignored (the core
also rejects them on a `Spend`). Parameters are
a `Pairs<PolicyId, List<AssetName>>` association list — an empty name list means
"any name of that policy" (allow) or "every name of that policy" (deny).

```ts
import { assetAllowListScript } from "@contracts-library/meshjs";

const allow = assetAllowListScript({
  wallet: { kind: "script", hash: walletHash },
  walletTokenName: WALLET_TOKEN_NAME,
  allowed: [
    [policyId, []],                            // any name of this policy
    [otherPolicy, ["544f4b"]],                 // only this name
  ],
});
const allowHash = resolveScriptHash(allow.code, allow.version);
// datum: { spenders: [{ scriptHash: allowHash, data: 0 }], depositors: [] }
```

`asset_deny_list` takes `denied` instead of `allowed`.

### `asset_deposit_allow_list` / `asset_deposit_deny_list`

Depositor-side counterparts (the `depositors` map): the same asset checks, run
on a `Deposit`, so they gate assets **entering** the wallet. Register them on
`Mint`/`UpdatePermissions` and invoke them via `depositorScripts`.

```ts
import { assetDepositAllowListScript } from "@contracts-library/meshjs";

const allow = assetDepositAllowListScript({
  wallet: { kind: "script", hash: walletHash },
  walletTokenName: WALLET_TOKEN_NAME,
  allowed: [[policyId, []]],
});
// datum: { spenders: [], depositors: [{ scriptHash, data: 0 }] }
```

### `fee_cap`

Caps the **fee** of every spend at `maxFee` lovelace. The fee is the one
outflow no output receives: it can't be redirected (it goes to the shared
reward pot), but without a cap a quorum could burn the wallet's ADA through it,
even when other restrictions (a recipient list, an asset list) stop it sending
funds anywhere. Delegate it alongside any combination of restrictions. The
lovelace-counting scripts (`lovelace_spending_limit`,
`lovelace_spending_period_limit`) already include the fee in the net outflow,
so a wallet using one of them may not need `fee_cap`.

`maxFee` must be positive and is a compile-time parameter, so each cap is a
distinct script hash. To raise it — for example after protocol-parameter
changes make fees more expensive — swap instances in **one**
`UpdatePermissions`: unregister the old hash and register the new one in the
same transaction, so the wallet is never uncapped. Leave headroom over your
real spend fees, which grow with the number of delegated scripts and their
execution units: a cap below the real fee blocks every spend until the admin
swaps it. Stateless (`data: 0`).

```ts
import { feeCapScript } from "@contracts-library/meshjs";

const cap = feeCapScript({
  wallet: { kind: "script", hash: walletHash },
  walletTokenName: WALLET_TOKEN_NAME,
  maxFee: 5_000_000,                          // spends may pay at most 5 ADA fee
});
const capHash = resolveScriptHash(cap.code, cap.version);
// datum: { spenders: [{ scriptHash: capHash, data: 0 }], depositors: [] }
```

### `recipient_datum_check`

Pins the **datum** of payouts to known scripts. A payout to a script under a
datum that script never accepts — missing, a hash nobody has the preimage of,
the wrong shape, or a value out of range — locks the funds for good, and no
other check notices: the recipient address is fine. For each listed **payment
credential** (any stake credential matches), every output paying it must carry
an **inline** datum satisfying that credential's `DataCheck`; `NoDatum` and
datum hashes are rejected, since neither can be inspected.

A `DataCheck` describes the expected value:

| `kind`          | Holds when the value is…                                          |
| --------------- | ----------------------------------------------------------------- |
| `anything`      | anything                                                          |
| `equals`        | exactly `value`                                                   |
| `oneOf`         | exactly one of `values` (non-empty)                               |
| `constr`        | constructor `index` with exactly one check per field, in order    |
| `intBetween`    | an integer in `[min, max]` (inclusive; `bigint` is fine)          |
| `bytesOfLength` | a byte string of exactly `length` bytes (28 for a key/script hash) |

`constr` nests, so a check can pin the shape of the recipient's datum type and
constrain individual fields. A value of the wrong kind (bytes where a
constructor is expected) rejects the spend.

```ts
import { recipientDatumCheckScript } from "@contracts-library/meshjs";

// The vault expects `VaultDatum { owner: ByteArray, unlock: Int }`.
const check = recipientDatumCheckScript({
  wallet: { kind: "script", hash: walletHash },
  walletTokenName: WALLET_TOKEN_NAME,
  rules: [
    {
      credential: { kind: "script", hash: vaultHash },
      check: {
        kind: "constr",
        index: 0,
        fields: [
          { kind: "equals", value: ownerKeyHash },       // our key, nobody else's
          { kind: "intBetween", min: 0, max: 1_000 },    // a sane unlock time
        ],
      },
    },
  ],
});
const checkHash = resolveScriptHash(check.code, check.version);
// datum: { spenders: [{ scriptHash: checkHash, data: 0 }], depositors: [] }
```

Things to know:

- **Unlisted credentials are not checked.** A payout to a script without a rule
  passes, whatever its datum. To also forbid unknown recipients, delegate a
  recipient allow-list (`full_recipient_allow_list`) alongside it.
- **Shape is not meaning.** A `constr` with `bytesOfLength(28)` accepts *any*
  28-byte hash, including the wrong owner. Pin values that matter with
  `equals` / `oneOf`. For checks the rule set cannot express (lists, maps,
  cross-field conditions), write your own delegated script around
  `payout_datums_valid` in `recipient_datum_logic.ak`, which takes the check
  as an Aiken function — e.g. a typed `expect d: VaultDatum = raw`.
- **The whole transaction is checked.** Like the recipient lists, every output
  paying a listed credential must comply, including outputs funded by other
  inputs.
- **Rules are part of the script hash.** Changing them (including reordering)
  is a new instance: swap it in **one** `UpdatePermissions`, unregistering the
  old hash and registering the new one, so payouts are never unchecked.
- **Invalid rule sets are refused.** Registration rejects a credential listed
  twice, a rule on the wallet itself (its outputs are always exempt), and a
  check no value can satisfy (`oneOf` with no values, `min > max`, a negative
  index or length, at any depth). `recipientDatumCheckScript` throws on the same
  mistakes, naming the offending rule.

Stateless (`data: 0`).

For custom scripts and hand-assembled transactions, the library exports
`registerWithdrawalScript`, `deregisterWithdrawalScript`, and
`invokeWithdrawalScript` (the builders call them internally via
`registerScripts` / `deregisterScripts` / `spenderScripts` /
`depositorScripts`), plus `withdrawalScriptAddress` for the script's reward
address. Depositor scripts use the same mechanics: publish on
`Mint`/`UpdatePermissions`, invoke on `Deposit`, unregister on
`UpdatePermissions`/`Close`.

## Off-chain usage: Tx3 client

The Tx3 implementation lives in
[`offchain/tx3/smart_wallet/`](../../offchain/tx3/smart_wallet/) with a generated
TypeScript client in `codegen/ts-client/smart-wallet` (regenerate it from
[`main.tx3`](../../offchain/tx3/smart_wallet/main.tx3) with `trix codegen`; do
not edit by hand).

Install the runtime SDK in the directory that consumes the client:

```sh
npm install tx3-sdk
```

### Set up the client

```ts
import { Client } from "./codegen/ts-client/smart-wallet/protocol";
import { Party } from "tx3-sdk";

const client = new Client({ endpoint: "http://localhost:8164" }, "local")
  .withAdmin(adminParty)                      // creates, reconfigures, closes; funds the seed
  .withDepositor(depositorParty)              // funds deposits (deposits are open)
  .withMember(memberParty)                    // the M-of-N signer (one key per party)
  .withWallet(Party.address(walletAddr))
  .withSettings(Party.address(settingsAddr));
```

Bind the protocol environment once per instance — the parameterized script
hash, its flat single-CBOR form, and the settings instance:

```ts
const env = {
  wallet_hash: walletHash,                    // also the NFT policy id
  wallet_script: flatWalletCbor,              // single-CBOR flat validator
  wallet_token_name: WALLET_TOKEN_NAME,
  settings_hash: settingsHash,
  settings_script: flatSettingsCbor,
};
```

Every `tx` exposes the four-stage lifecycle `resolve → sign → submit → wait`
(see the [Tx3 consuming guide](https://docs.txpipe.io/tx3/consuming/quick-start)).

### Key actions

```ts
// Launch a settings instance holding the wallet's M-of-N config (fixture)
await client
  .launchSettings({ seed: settingsSeedRef, wallet_config: walletConfig, out_ix: 0 })
  .env(env).resolve().then((r) => r.sign()).then((s) => s.submit());

// Create the wallet: spend the one-shot seed, mint the NFT (empty maps)
await client
  .mintWallet({ seed: walletSeedRef, out_ix: 0 })
  .env(env).resolve().then((r) => r.sign()).then((s) => s.submit());

// Deposit: the depositor funds ADA; spenders preserved, depositor keys fixed
await client
  .deposit({ deposit_ada: 1_000_000, out_ix: 0 })
  .env(env).resolve().then((r) => r.sign()).then((s) => s.submit());

// Spend: the M-of-N floor signs; the wallet continues with the remainder
await client
  .spend({ settings_ref: settingsRef, payout_address: memberAddress, payout_ada: 1_000_000 })
  .env(env).resolve().then((r) => r.sign()).then((s) => s.submit());

// Update permissions: the admin rewrites the (empty) permission set
await client
  .updatePermissions({ out_ix: 0 })
  .env(env).resolve().then((r) => r.sign()).then((s) => s.submit());

// Close: burn the NFT and release the funds (irreversible)
await client
  .close({})
  .env(env).resolve().then((r) => r.sign()).then((s) => s.submit());
```

In the Tx3 wire form the `WalletConfig` members are `Bytes`, not hex strings —
unlike the MeshJS mirror. The generated parameter types may name fields in
camelCase while the template's runtime arguments are snake_case; cast at each
call site, as the reference suite does
([`offchain/tx3/smart_wallet/tests/devnet.test.ts`](../../offchain/tx3/smart_wallet/tests/devnet.test.ts)).

### Scope: no delegated withdrawal scripts

Tx3 v1beta0 has no block for Cardano registration/unregistration certificates,
which the on-chain `Mint` / `UpdatePermissions` / `Close` endpoints require (CIP-69
`publish` handlers). Consequently **every wallet produced by this reference
carries empty `spenders` and `depositors` maps**, where the on-chain publication
and unregistration checks are vacuously true. Spending a wallet that already
delegates to scripts remains valid on-chain, but such a wallet cannot be
produced or torn down through Tx3 until upstream certificate support lands
([tx3-lang/tx3#164](https://github.com/tx3-lang/tx3/issues/164)). The maps'
values travel as opaque `Bytes` and are only usable empty today. With an empty
`depositors` map, deposits are open — `Depositor` is not an authorization role,
just the funding party.

`Admin` and `Member` are the key-authorized roles. The M-of-N floor supports N
members on-chain, but a Tx3 party is a single key, so the reference and its
tests use a 1-of-1 wallet.

## Gotchas and safety notes

- **The admin is immutable.** `admin` is a compile-time parameter, so control
  cannot be handed off without redeploying (a new script hash/address). The
  spec's roadmap is to express admin authorization as an ordinary delegated
  withdrawal script.
- **Members are key hashes today.** `WalletConfig.members` is
  `List<VerificationKeyHash>` and `Spend` counts required signers, so the
  design's aspiration that a member may itself be a script credential is not
  implemented. A floor of script credentials needs a custom fork.
- **Wallet-parameterized scripts cannot be shared.** Each delegated script
  instance pins one wallet payment credential *and* the asset name of that
  wallet's NFT in its hash, so its state belongs to exactly one wallet. Sharing
  one script instance across wallets is on the roadmap, not implemented.
- **One wallet per script address.** The one-shot seed mints a single NFT ever;
  parameterizing a fresh deployment with the same seed produces the same script
  hash and cannot mint a second wallet.
- **Closing is irreversible.** The seed nonce is spent and the NFT burned; the
  same script hash can never host another wallet.
- **`Close` is an admin escape hatch.** The admin can drain the wallet to any
  address with `Close`, without member signatures or delegated-script approval.
- **Payout datums are not checked by default.** A spend to a third-party
  script under a datum it never accepts locks those funds permanently. Delegate
  `recipient_datum_check` for the scripts the wallet pays, and validate datums
  against the recipient's blueprint off-chain before signing.
- **The wallet must survive a spend.** `Spend` requires an NFT-bearing
  continuation at the wallet address, with `depositors` unchanged, the
  `spenders` key set fixed, and a value no greater than the input's. Removing
  the NFT, adding value, or creating any other NFT-less output at the wallet
  address is rejected; only `Close` destroys the wallet.
- **The settings config is trusted.** The wallet reads `members`/`threshold`
  from the settings `current` without validating the settings contract; whoever
  controls the settings instance controls spend authority. `members` is treated
  as a set, and a threshold outside `0 < threshold <= distinct members` makes
  every spend fail.
- **Deposits run the deposit scripts, not the spenders.** Every `depositors`
  script must be invoked as a withdraw-0 (with an empty map, deposits are
  open). `spenders` must come back byte-identical and the `depositors` keys
  fixed; depositor `Data` may advance, with each script enforcing its own
  transition.
- **Permission keys are admin-only.** Adding or removing entries in `spenders`
  or `depositors` is reserved for `UpdatePermissions`: a `Spend` keeps the
  `spenders` key set fixed (and `depositors` fully unchanged) and a `Deposit`
  keeps the `depositors` key set fixed.
- **Delegated scripts are trusted.** The core does not bound an entry's `Data`
  size or semantics: a buggy or malicious script can bloat the datum, rewrite
  its own state, or refuse to unregister (blocking `Close`/removal). Vet scripts
  before delegating them — see [`spec.md`](spec.md) §6.
- **Pre-registered credentials cannot be added.** A stake credential registered
  before the wallet adds its script (for example with a legacy certificate that
  needs no witness) cannot be registered again, and the wallet requires a
  `Publish` witness for additions. Unregister it first — the reference
  `publish` handlers may refuse an out-of-band unregistration — and always add
  scripts through `Mint` / `UpdatePermissions`.
- **UpdatePermissions may top up ADA only.** Every non-ADA asset (including the
  NFT) must remain exactly the same. `topUpLovelace` is an explicit exception:
  the added ADA does not pass through the `depositors`, unlike a `Deposit`.
- **Kept scripts must be byte-identical.** `UpdatePermissions` compares each kept
  script's `Data` by CBOR serialization. Removing and re-registering the same
  hash in one transaction still counts as “kept”, so its `Data` must remain
  identical. Reset or re-initialize a script by removing it in one transaction
  and re-adding it in a later transaction.
- **Spending limits cap lovelace only.** `lovelace_spending_limit` and
  `lovelace_spending_period_limit` count only the wallet's lovelace; native
  tokens can leave in any amount. If the wallet holds tokens, pair them with
  `asset_allow_list` (or `asset_deny_list`) to control which tokens may move.
- **`lovelace_spending_limit` is strict.** The boundary is
  `input - output < bound`; a payout exactly equal to `bound` is rejected. Sums cover only the NFT-bearing
  UTxOs at the wallet's payment credential; the core rejects any other output
  there, so a spend that recreates value at the wallet address nets it out.
- **Recipient lists guard off-output outflows.** By default
  (`outflowGuard: "noHiddenOutflows"`) the four recipient-list scripts reject
  any transaction with governance proposals, a treasury donation, or a
  deposit-taking certificate (`RegisterCredential`,
  `RegisterAndDelegateCredential`, `RegisterDelegateRepresentative`,
  `RegisterStakePool`), since those deposits are refunded to a credential the
  list cannot check, even when other inputs fund them. To batch such actions
  into a wallet spend, deploy the list with `outflowGuard: "coveredOutflows"`
  and fund them from a key-held input: the outputs plus the fee must hold at
  least all script-held lovelace coming in (script inputs, the wallet's
  included, script reward withdrawals and DRep refunds), and a script stake
  unregistration is rejected. Either way, every output (including other
  parties' change) must still pass the list. They don't cap the fee: delegate
  `fee_cap` for that.
- **Stateful scripts need both validity bounds.** `spending_window` reads the
  lower bound as the current time and requires the output state to record the
  finite upper bound, so always set `invalidBeforeSlot` and
  `invalidHereafterSlot` (or `invalid_before` / `invalid_hereafter`) and write
  the upper slot's start milliseconds into `lastUpper`.
- **Script credentials need manual wiring (MeshJS).** The builders add required
  signers for key credentials only; to authorize as a script admin (multisig,
  DAO, or another withdraw-0-capable script), pass the `authorizer` option (see
  [`offchain/meshjs/lib/src/authorization.ts`](../../offchain/meshjs/lib/src/authorization.ts)
  and ARCHITECTURE.md §3). The script must implement a `withdraw` handler; the
  reference `smart_wallet` validator is spend/mint-only and cannot administer
  another wallet. Depositor scripts are not a credential: invoke them through
  `depositorScripts`.
- **Tx3 carries no withdrawal scripts.** Until upstream certificate support,
  Tx3 wallets have empty `spenders` / `depositors` maps, `Admin`/`Member` are
  key-authorized, and the attack-path / devnet-kit transactions
  (`spendWithoutMemberSignatureAttack`, `devnetPay`, …) are test-only — never use
  them in production.

## Where to go next

- [Spec](spec.md) — full behavior, invariants (§7), threat model (§8), and the
  protocol roadmap (§2).
- [Design](design.typ) — transaction diagrams for mint, spend, update
  permissions, deposit, close, and the stateful spending-window example.
- [On-chain code](../../onchain/validators/smart_wallet/) — reference
  validators; composable predicates and the withdrawal-script framework in
  [`onchain/lib/smart_wallet/`](../../onchain/lib/smart_wallet/).
- [MeshJS e2e tests](../../offchain/meshjs/e2e/test/smart_wallet.e2e.test.ts) —
  the core lifecycle plus `lovelace_spending_limit` / `spending_window` against a Yaci
  devnet, including must-reject cases.
- [Tx3 devnet test](../../offchain/tx3/smart_wallet/tests/devnet.test.ts) and
  [Tx3 README](../../offchain/tx3/smart_wallet/README.md) — the key-authorized
  core lifecycle with the generated client.
- [Settings usage guide](../settings/usage.md) — operating the settings
  instance that governs this wallet's M-of-N floor.
- [Architecture](../ARCHITECTURE.md) — composability conventions shared by
  every contract in the library.
