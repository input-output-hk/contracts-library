# Settings Protocol Specification

This specification describes [the Settings snapshot at `edf4628`](https://github.com/input-output-hk/contracts-library/tree/edf462893d0b766640fe80b8e1ca6726b3dd1708) used for formal verification.

## 1. Summary

This protocol is meant to manage the settings of another (a.k.a., "main") protocol.

An instance of this protocol governs a single UTxO (called the "Settings UTxO") that, in its datum, contains the main protocol's settings. This UTxO, uniquely identified by the "Settings NFT" minted at deploy-time, contains a datum with three fields: the current settings, optionally the next settings, and optionally when the next settings will be applied if approved.

The way it works is:

1. The _applier_ creates the first instance of the Settings protocol by minting the "Settings NFT" and locking it in the "Settings UTxO" containing the main protocol settings in its datum.
2. The main protocol consumes those settings by reading them via reference inputs.
3. A change is proposed by the _proposer_, which provides the possible next settings and when they will be applied if approved.
4. Once the delay has passed, the _applier_ replaces the current settings with the new ones (if it chooses to accept them). Effectively changing the settings for the main protocol.
5. Once an instance of the protocol is no longer needed, the Settings UTxO can be consumed while burning the NFT permanently.

## 2. Design choices and limitations

### Design choices

| Decision            | Choice                                       | Rationale                                                                                                                                            |
| ------------------- | -------------------------------------------- | -----------------------------------------------------------------------------------------------------------------------------------------------------|
| Instance identity   | **One NFT-guarded UTxO (thread token)**      | The whole state lives in one UTxO.                                                                                                                   |
| Instance uniqueness | **One-shot mint via a seed UTxO nonce**      | Minting `+1` requires spending the parameterized `seed_utxo`. A UTxO can be spent only once, so a second instance differs by construction.           |
| Change mechanism    | **Propose / delayed apply split**            | The **proposer** can never change the settings directly. A proposal must sit _at least_ for `apply_delay` before the **applier** can commit to it.   |
| Parameter value     | **Arbitrary `Data` + `validate_datum` hook** | The validator is agnostic about what the setting contains. A deployer-supplied predicate constrains admissible values.                               |
| Authorization       | **Pluggable `Credential`**                   | `propose_auth` and `apply_auth` are flexible `Credential`s, so a key, multisig, DAO, or smart wallet can fill either role.                           |
| Teardown            | **Burn to close**                            | Closing burns the NFT. The seed nonce is already spent, so you can never relaunch the instance.                                                     |

### Limitations

The validators delegate the _meaning_ of the setting value to the
`validate_datum` predicate: a `True` stub in the reference `settings`
validator and `Constr(0, [_])` in `settings_typed` (§3.d). Neither constrains
`apply_delay` (a negative delay would admit immediate applies). The delay
anchors to the propose transaction's validity upper bound, which the ledger
forces to cover the inclusion slot (§5.b), closing is irreversible, and the
staking credential is frozen at launch. The full list of assumptions and
out-of-scope items is §6.a.

## 3. Glossary

### 3.a Roles

- **Applier** (`apply_auth`): Launches the instance, applies a pending proposal once `now >= next_apply`, and closes the instance.
- **Proposer** (`propose_auth`): Writes or replaces the pending pair `(next, next_apply)` while preserving `current`. The proposer and applier roles may share a credential.
- **Consumer**: Any party that reads `current` from the Settings UTxO as a reference input.

### 3.b Constants

Baked into the script hash (the validator is parameterized by them):

| Parameter             | Type                 | Meaning                                                                                |
| --------------------- | -------------------- | ---------------------------------------------------------------------------------------|
| `seed_utxo`           | `OutputReference`    | One-shot nonce; must be spent to mint.                                                 |
| `propose_auth`        | `Credential`         | Who may `Propose`.                                                                     |
| `apply_auth`          | `Credential`         | Who may launch, `Apply`, and `Close`.                                                  |
| `apply_delay`         | `Int` (milliseconds) | Delay added to the proposal’s finite validity upper bound (§5.b) to determine the earliest allowed deadline. |
| `settings_token_name` | `AssetName`          | Name of the instance NFT under the script's policy.                                    |

The **policy id** `policy_id ≜ hash(validator params)` is the minting policy of
the Settings NFT and the payment credential of the Settings address; it is
denoted `policy` in §6.c and §6.d.

### 3.c Tokens

- **Settings NFT** — the instance token, `(policy_id, settings_token_name)`.
  - **Identity and supply.** Exactly one is minted, at deploy time, under `policy_id` with the parameterized `settings_token_name`.
  - **One-shot.** Minting `+1` requires spending the one-shot `seed_utxo`, and a burned NFT can never be re-minted, so at most one Settings NFT (hence one Settings UTxO) can ever exist. (I2)
  - **Custody.** The NFT never leaves the Settings UTxO: every continuation and the launch output carry exactly the NFT and no other multi-asset; it cannot be separated from the state, duplicated, or joined by smuggled tokens. (I3)

### 3.d Validators

The protocol ships two reference validators under `onchain/validators/settings/`,
both parameterized by the constants of §3.b and sharing the same dispatch logic:

- **`settings`** (`settings.ak`) — reference validator. Its `validate_datum`
  predicate is the constant `True`, so any well-formed value is admissible
  (§6.a).
- **`settings_typed`** (`settings_typed.ak`) accepts exactly `Constr(0, [_])`,
  a constructor with one field that can hold any `Data` (§6.d R7). [Pinned predicate](https://github.com/input-output-hk/contracts-library/blob/edf462893d0b766640fe80b8e1ca6726b3dd1708/onchain/lib/settings/typed.ak)

Both validators expose the same two endpoints. The shared `reference_spend`
and `reference_mint` dispatchers pass each validator's `validate_datum` to
the mint, propose and apply rules. [Pinned dispatchers](https://github.com/input-output-hk/contracts-library/blob/edf462893d0b766640fe80b8e1ca6726b3dd1708/onchain/lib/settings/reference.ak)

Both current wrappers import `contracts_library/settings/reference` from the
`contracts-library-aiken` package. The typed wrapper also imports its predicate
from `contracts_library/settings/typed`.
[Reference wrapper](../../onchain/validators/settings/settings.ak) · [Typed wrapper](../../onchain/validators/settings/settings_typed.ak)

**Spend** (on the Settings UTxO):

| Redeemer             | Action                                                                |
| -------------------- | --------------------------------------------------------------------- |
| `Propose { out_ix }` | Proposer writes the pending pair.                                     |
| `Apply { out_ix }`   | Applier commits the pending value once the delay has passed.          |
| `Close`              | Applier closes the instance (must be accompanied by the `Burn` mint). |

**Mint** (under `policy_id`):

| Redeemer          | Action                              |
| ----------------- | ----------------------------------- |
| `Mint { out_ix }` | Launch: mint the NFT exactly once.  |
| `Burn`            | Mint-side of `Close`: burn the NFT. |

`out_ix` is the index of the Settings UTxO in the transaction's output list (the
continuation output). The validator checks that output in full and ignores the
rest. Admissible setting values are constrained by the `validate_datum` predicate
(§3.b); the two validators differ only in that predicate.

## 4. UTxOs

The protocol's entire on-chain state is a single UTxO.

### 4.a Settings UTxO

The Settings UTxO is uniquely identified by the Settings NFT (§3.c) and locked at the Settings address: payment credential `Script(policy_id)` (staking any). The staking credential is frozen at launch — see §6.a.

**Datum** (inline):

| Field        | Type           | Meaning                                                                     |
| ------------ | -------------- | --------------------------------------------------------------------------- |
| `current`    | `Data`         | The active setting value.                                                   |
| `next`       | `Option<Data>` | The proposed next value (if any).                                           |
| `next_apply` | `Option<Int>`  | POSIX time (milliseconds) at or after which `next` may be applied (if any). |

A genuine Settings output has `next` and `next_apply` either both `None` or both `Some`. The lifecycle establishes this pairing: launch produces both `None`; `Propose` produces both `Some`; `Apply` returns both `None`. State transitions:

```
Mint (Launch)    ⊥  ─────────────────────────────────► (d, None, None)

Propose          (d, ·, ·) ──────────────────────────► (d, Some(d′), Some(t))
                                                             with t ≥ upper + apply_delay,
                                                             d′ ≠ d and validate_datum(d′)

Apply            (d, Some(d′), Some(t)), now ≥ t ────► (d′, None, None)

Close + Burn     (·, ·, ·) ──────────────────────────► ⊥
```

**Value.** Launch creates a genuine Settings output with the named NFT as its only non-ADA asset. On `Propose` and `Apply`, the continuation preserves the input's non-ADA assets and carries at least its lovelace. Starting from a genuine Settings input, these checks preserve the NFT and its custody.

## 5. Transactions

All possible protocol transactions.

Scripts cannot read a clock; they read the transaction's validity range.
Throughout this section, `now` ≜ the validity range's **lower bound** and
`upper` ≜ its **upper bound** (POSIX milliseconds, slot-start interpretation —
see §6.a). The two temporal rules read opposite bounds:

- **`Propose` MUST have a finite `upper`** (§5.b): the delay anchors to it, so
  an unbounded-above range is rejected. The ledger only includes a transaction
  whose validity range covers the actual slot, so `upper` cannot be chosen
  before the proposal lands on-chain.
- **`Apply` MUST have a finite `now`**: an unbounded-below range is rejected
  (there is no meaningful `now`). Because the ledger guarantees the real slot
  is `>= lower bound`, requiring `now >= next_apply` guarantees the applier
  cannot commit a proposal before `next_apply` has truly passed.

### 5.a Deploy Settings

This transaction deploys the **Settings UTxO**, which holds the main protocol parameters. The **SettingsNFT** minted from the **Settings Policy** uniquely identifies the **Settings UTxO** and validates the datum’s correctness. Other protocols will use this **Settings UTxO** as a reference input.

**Transaction overview:**

|                    |                                                                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Inputs**         | The parameterized `seed_utxo`. Any wallet UTxO.                                                                                                                                                  |
| **Outputs**        | One **Settings UTxO** at `out_ix`: payment credential `Script(policy_id)` (staking any), value = ADA + exactly the NFT (§4.a), **inline datum**, no reference script. Datum = `SettingsDatum { current, next: None, next_apply: None }` with `validate_datum(current)`. |
| **Mint**           | Exactly one token minted under `policy_id`: `(settings_token_name, 1)`.                                                                                                                          |
| **Redeemer**       | mint `Mint { out_ix }`.                                                                                                                                                                          |
| **Authorization**  | `apply_auth` satisfied.                                                                                                                                                                          |
| **Validity range** | Unconstrained.                                                                                                                                                                                   |

### 5.b Propose

|                    |                                                                                                                                                                                                                                                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Inputs**         | The settings UTxO.                                                                                                                                                                                                                                                                                                     |
| **Outputs**        | One **continuation** at `out_ix`: address **equal to the spent input's address** (payment and staking part); value preserves the spent input's non-ADA assets exactly and has at least its lovelace (so it contains exactly the NFT and no other token); **inline datum**, no reference script. Datum = `SettingsDatum { current, next: Some(d), next_apply: Some(t) }` with `t ≥ upper + apply_delay`, `validate_datum(d)` and `d ≠ current`. |
| **Redeemer**       | spend `Propose { out_ix }`.                                                                                                                                                                                                                                                                                            |
| **Validity range** | Upper bound **finite**; `upper` = upper bound anchors the delay (§5).                                                                                                                                                                                                                                                  |
| **Authorization**  | `propose_auth` satisfied.                                                                                                                                                                                                                                                                                              |

The spent datum's `next`/`next_apply` are **ignored**: proposing always writes a
fresh pending pair and thereby supersedes any pending proposal (and resets the
earliest apply time to `upper + apply_delay`; the proposer may choose a later
`t`).

### 5.c Apply

|                    |                                                                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Inputs**         | The settings UTxO, whose datum has `next = Some(d)` and `next_apply = Some(t)`.                                                                     |
| **Outputs**        | One **continuation** at `out_ix`, same form as §5.b, including preservation of the input's non-ADA assets and at least its lovelace. Datum = `SettingsDatum { current: d, next: None, next_apply: None }` with `validate_datum(d)`. |
| **Redeemer**       | spend `Apply { out_ix }`.                                                                                                                           |
| **Validity range** | Lower bound **finite** and `now >= t` (§5).                                                                                                         |
| **Authorization**  | `apply_auth` satisfied.                                                                                                                             |

### 5.d Close

|                    |                                                                                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Inputs**         | The settings UTxO.                                                                                                                                                                                      |
| **Outputs**        | No continuation required; the remainder (ada) may go anywhere.                                                                                                                                          |
| **Mint**           | The NFT is burned: the minted bundle under `policy_id` is exactly one pair with quantity `-1` (the spend side demands a negative quantity under the policy; the `Burn` mint side demands exactly `-1`). |
| **Redeemer**       | spend `Close` **and** mint `Burn`.                                                                                                                                                                      |
| **Authorization**  | `apply_auth` satisfied.                                                                                                                                                                                 |
| **Validity range** | Unconstrained. The close helper reads no datum fields.                                                                                                                                                                   |

Closing is irreversible: the NFT is gone and the seed nonce is already spent, so
no instance can ever exist again at this script address.

## 6. Threat model

Attacks the protocol defends against, each backed by the invariants of §6.b:

- **Action authorization.** Each action checks the credential configured for
  its role. `Close` checks the applier credential. The combined close and burn
  guarantee relies on genuine Settings state and ledger validation. (I1)
- **Premature apply.** `now >= next_apply` with `now` read from the validity
  lower bound (§5). A proposal cannot be committed before its deadline. (I4)
- **Backdated proposals.** The delay anchors to the propose transaction's
  validity **upper** bound (§5.b): the ledger only includes a transaction whose
  range covers the actual slot, so backdating the lower bound cannot shorten
  the enforced delay. (I4, I7)
- **Instance duplication.** The seed nonce and the mint checks make the NFT
  one-shot: minting `+1` requires spending `seed_utxo`, which can happen once;
  the mint must be exactly one token with the parameterized name. (I2)
- **NFT detachment / state theft.** Continuations must keep the NFT at the exact
  settings address; an attacker cannot spend the settings UTxO and route the NFT
  elsewhere, nor park a "state" UTxO without it. (I3)
- **Continuation value reduction.** Propose and Apply must preserve the input's
  lovelace (or add to it) while retaining exactly its non-ADA assets, so neither
  authorized role can siphon ADA from the Settings UTxO during a state change.
  (I3, I9)
- **Continuation tampering.** The continuation datum must equal the expected
  `SettingsDatum` exactly: a proponent cannot rewrite `current`, and an applier
  cannot apply a different `next` than the one pending. (I7)
- **No-op proposals.** `d ≠ current` blocks propose-without-change. (I6)
- **Fake settings outputs.** The launch output's payment credential must be
  `Script(policy_id)`; continuations must reproduce the spent input's full
  address. The value checks reject outputs carrying the NFT alongside smuggled
  tokens. (I3, I8)
- **No double-satisfaction or batching surface.** The one-shot NFT guarantees
  that at most one settings UTxO exists, so a transaction spends at most one
  contract input. The single continuation identified by `out_ix` is checked in
  full, and merging or splitting instances is impossible. The validator makes no
  assertion about total transaction input/output counts. (I8)

### 6.a Assumptions / out of scope

- **Genuine Settings input.** Lifecycle proofs start at launch and follow accepted
  continuations. A single-transition proof may assume the spent input comes from
  that lifecycle. Use the ledger-supplied spending datum for that input.
  Ledger spending validation binds the input’s payment credential to the
  invoked script.
- **Ledger validation.** Claims about authorization, real time, and NFT supply
  rely on ledger validation of witnesses, validity ranges, asset balance, and
  one-time consumption of inputs.
- **The validator variant fixes `validate_datum`.** The reference `settings`
  validator uses a `True` stub; `settings_typed` ships a concrete predicate
  (`Constr(0, [_])`, §3.d). A custom validator can pass its own predicate to
  `reference_spend` and `reference_mint`. The predicate is part of the script code.
- **`apply_delay` is trusted at deployment.** The reference validator does not
  constrain it (a negative delay would admit immediate applies); it is part of
  the script hash, so all parties can see it. A nonnegative waiting-period guarantee assumes `apply_delay ≥ 0`.
- **Each proposal sets its own deadline floor.** The continuation's
  `next_apply` must be at least `upper + apply_delay`, using that proposal's
  finite validity upper bound (§5.b). Replacing a proposal writes a new
  pending pair with a deadline that meets this floor. The reference builders
  use `upper + apply_delay`. The ledger requires the proposal's inclusion
  time to fall within its validity range.
- **Closing is irreversible.** After `Close`, no instance can be relaunched at
  this script hash (seed spent, NFT burned).
- **The staking credential is frozen at launch.** The launch output may pick any
  staking part (§5.a), but every continuation must reproduce the spent input's
  full address. Moving the instance to a new staking key requires a fresh deployment under a new script hash.
- **Consumers are off-chain (or other validators).** The settings validator
  provides no read endpoint; consumers check `current` from the UTxO's datum,
  typically via a reference input (`settings/utils.get_settings_datum`).
- **Slot/ms rounding.** The ledger's bounds are slot-granular; the validator
  interprets them in milliseconds (slot-start time; the upper bound is
  exclusive — the start of the slot after the last valid slot). Off-chain
  builders must compute `next_apply` from the same conversion of the validity
  upper bound (the reference builders do).

### 6.b Invariants

- **I1 — Action authorization.** `Propose` requires `propose_auth`. Launch,
  `Apply`, and `Close` require `apply_auth`. The authorized burn claim concerns
  the combined lifecycle transition under §6.a.
- **I2 — Single instance.** At most one genuine Settings UTxO is live at a time
  for a parameterized script. Launch spends the one-shot `seed_utxo`.
- **I3 — NFT custody.** Launch places the configured NFT in the Settings UTxO.
  Each genuine continuation preserves the NFT and the full address.
- **I4 — Delayed apply.** An `Apply` is valid only when `now >= next_apply` for
  a pending pair, so a proposal is never committed before its delay has elapsed
  relative to the proposal's reference time: the validity **upper** bound that
  anchors the delay (I7), which the ledger forces to cover the inclusion slot.
- **I5 — Datum well-formedness.** In genuine Settings outputs, `next` and `next_apply` are both `None`
  or both `Some`: launch and `Apply` produce the `None` pair and `Propose`
  produces the `Some` pair required by `Apply`.
- **I6 — No no-op proposals.** `Propose` rejects a pending value equal to `current`.
- **I7 — State integrity.** `Propose` preserves `current` and writes
  `next_apply ≥ upper + apply_delay` (the reference builders use
  `upper + apply_delay`, where `upper` is the propose transaction's bounded
  validity window's end); `Apply` promotes the pending `next` to `current` and
  clears the pair. The continuation datum must equal the expected one exactly.
- **I8 — Composability.** The validator asserts only about its own input, the
  seed input (at launch), the mint under its own policy, the single output named
  by `out_ix`, the validity range, and the required authorization. It never
  asserts total input/output counts or unrelated value.
- **I9 — Continuation value preservation.** Propose and Apply continuations
  preserve the spent input's non-ADA assets exactly and carry at least its
  lovelace. They may add lovelace, but cannot remove it.

### 6.c Completeness (must accept)

> For formal verification. Per redeemer, a **sufficient** condition: a
> conjunction Φ such that `accepts(...) ⇐ Φ`. Proving it rules out _false
> negatives_ (honest spends that get stuck). It is the `⇐` direction of the
> characterization `accepts ⟺ Φ`; §6.d is the `⇒` direction.
>
> Throughout, `now ≜ lower_bound(validity_range)`,
> `upper ≜ upper_bound(validity_range)` (§5) and
> `policy ≜ hash(validator params)` (§3.b). "The own input" is the contract
> input being validated.

#### `Mint { out_ix }` (Launch)

Returns `True` if **all** of:

- **M1 (mint form).** The minted bundle under `policy` consists of exactly one
  pair `(name, quantity)` with `name == settings_token_name` and
  `quantity == 1`.
- **M2 (seed spent).** `seed_utxo` is among the transaction inputs.
- **M3 (output form).** The output at `out_ix` exists; its payment credential is
  `Script(policy)`; its value contains exactly the NFT and no other multi-asset;
  its datum is **inline**; it carries no reference script.
- **M4 (initial datum).** That datum is
  `SettingsDatum { current, next: None, next_apply: None }` with
  `validate_datum(current)`.
- **M5 (auth).** `apply_auth` is satisfied (key in `extra_signatories`, or
  script invoked via a withdrawal).

#### `Propose { out_ix }`

Returns `True` if **all** of:

- **P0 (time).** The validity range has a **finite** upper bound.
- **P1 (auth).** `propose_auth` is satisfied.
- **P2 (input datum).** The spent input carries a resolvable
  `SettingsDatum { current, .. }` (its `next`/`next_apply` are unconstrained).
- **P3 (continuation form).** The input lookup resolves the own input. The
  output at `out_ix` has the same full address and non-ADA assets as the input,
  at least its lovelace, and an inline datum with no reference script. NFT
  custody follows from the genuine-input premise (§6.a).
- **P4 (continuation datum).** That datum is
  `SettingsDatum { current, next: Some(d), next_apply: Some(t) }` with
  `t ≥ upper + apply_delay`, `validate_datum(d)` and `d ≠ current`.

#### `Apply { out_ix }`

Returns `True` if **all** of:

- **A0 (time).** The validity range has a **finite** lower bound.
- **A1 (auth).** `apply_auth` is satisfied.
- **A2 (pending pair).** The spent datum is
  `SettingsDatum { next: Some(d), next_apply: Some(t), .. }`.
- **A3 (delay).** `now >= t`.
- **A4 (continuation form).** As P3, including preservation of the spent input's
  lovelace and exact non-ADA assets.
- **A5 (continuation datum).** That datum is
  `SettingsDatum { current: d, next: None, next_apply: None }` with
  `validate_datum(d)`.

#### `Close` (with `Burn`)

Returns `True` if **all** of:

- **C1 (auth).** `apply_auth` is satisfied.
- **C2 (burn).** The minted bundle under `policy` is exactly one pair with
  `quantity == -1` (the `Burn` mint endpoint demands exactly `-1`; the `Close`
  spend endpoint demands a negative quantity under the policy).
- **C3 (own input).** The own input's payment credential is a script (its hash
  is used to look up the burn; for any spend of this validator it equals
  `policy`).

The `Close` helper imposes no validity-range, datum-field, or output conditions. The spending entry still receives `Option<SettingsDatum>`.

> **Boundary note.** A3 is _non-strict_: an apply whose lower bound is exactly
> `next_apply` is accepted. A formalization should model the `Apply`
> precondition as `now ≥ next_apply`, not `>`.

### 6.d Soundness (must reject)

An applicable condition below rules out acceptance. Rejection includes failed
decoding and failed `expect` checks. Record evaluator bounds separately in
formal verification results.

- **R1 (unauthorized `Propose`).** Redeemer is `Propose` and `propose_auth` is
  **not** satisfied. _(¬P1, I1)_
- **R2 (unauthorized launch/`Apply`/`Close`).** Redeemer is `Mint`, `Apply`, or
  `Close` and `apply_auth` is **not** satisfied. _(¬M5, ¬A1, ¬C1, I1)_
- **R3 (apply timing).** `Apply` requires a finite lower validity bound at
  or after the pending deadline. _(¬A0, ¬A3, I4)_
- **R4 (apply without a pending pair).** `Apply` requires both pending fields.
  _(¬A2, I5)_
- **R5 (incorrect continuation datum).** `Propose` requires the continuation to
  preserve `current` and satisfy the pending-pair conditions in `P4`. `Apply`
  requires exactly the promoted datum from `A5`. _(¬P4, ¬A5, I7)_
- **R6 (no-op proposal).** Redeemer is `Propose` and the proposed value equals
  `current`. _(¬P4's `d ≠ current`, I6)_
- **R7 (invalid setting value).** Redeemer is `Mint`, `Propose`, or `Apply` and
  `validate_datum` is false for the `current` (launch) or proposed `next`.
  _(¬M4, ¬P4, ¬A5)_
- **R8 (output value or address).** Launch requires the script payment
  credential and exactly one named NFT as the only non-ADA asset. `Propose`
  and `Apply` require the full input address, exact non-ADA preservation, and
  at least the input's lovelace. _(¬M3, ¬P3, ¬A4, I3, I9)_
- **R9 (non-inline datum or reference script on the output).** The launch or
  continuation output's datum is not inline, or the output carries a reference
  script. _(¬M3, ¬P3, ¬A4, §6)_
- **R10 (second launch).** Redeemer is `Mint` and `seed_utxo` is not among the
  inputs — which, once the seed is spent, is the only possible state, so a
  re-launch can never satisfy M2. _(¬M2, I2)_
- **R11 (mint or burn bundle).** `Mint` requires one named asset entry of
  quantity `1` under the policy. `Close` requires one negative entry under
  the policy, and `Burn` requires one entry of quantity `-1`. The configured
  NFT's identity at close follows from the lifecycle premises (§6.a).
  _(¬M1, ¬C2)_
- **R12 (unbounded proposal).** `Propose` requires a finite upper validity
  bound. _(¬P0, I4)_
- **R13 (missing selected output).** `Mint`, `Propose`, and `Apply` require an
  existing output at the index `out_ix`. _(¬M3, ¬P3, ¬A4)_

#### Scope of the formalization

What is an **axiom** (assumed, not proven on-chain) versus a **proof
obligation**:

- **Launch checks its output and initial datum.** The reference validator
  uses the constant `True` predicate for the setting payload (§6.a).
- **Time uses validity bounds.** `Propose` reads the finite upper bound and
  `Apply` reads the finite lower bound. The link to inclusion time relies on
  the ledger and slot-start conversion (§5, §6.a).
- **The one-shot NFT property** is a lemma about the seed nonce: inputs cannot
  be double-spent (ledger axiom), so `Mint` can pass at most once (R10).
- **Composability (I8).** Compiled-script proofs state the transaction shapes
  and execution bounds under which varying unrelated inputs or outputs
  preserves the validator's acceptance result.
