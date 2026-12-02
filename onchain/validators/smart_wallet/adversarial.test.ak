//// Adversarial tests for the smart wallet: each scenario runs the core wallet
//// validator and the delegated withdrawal scripts against the *same*
//// transaction, as the ledger would.
////
//// Tests marked `fail` assert that the attack transaction is rejected. Those
//// tagged `KNOWN ISSUE` are accepted by the current validators and therefore
//// fail until the corresponding fix lands; the `control_*` tests check that the
//// fixtures themselves describe valid, honest transactions.

use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/interval
use cardano/address.{
  Address, Credential, Inline, Script, VerificationKey, from_script,
  from_verification_key,
}
use cardano/assets.{Assets}
use cardano/certificate.{Certificate, RegisterCredential, UnregisterCredential}
use cardano/transaction.{
  Datum, DatumHash, InlineDatum, Input, NoDatum, Output, OutputReference,
  Publish, Transaction, placeholder,
}
use contracts_library/settings/types as settings_types
use contracts_library/smart_wallet/checks
use contracts_library/smart_wallet/types.{
  Deposit, Mint, Spend, SpendRedeemer, UpdatePermissions, WalletConfig,
  WalletDatum,
}
use contracts_library/smart_wallet/withdrawal_scripts/lovelace_spending_period_limit_logic.{
  SpendingPeriodState,
}
use contracts_library/smart_wallet/withdrawal_scripts/recipient_datum_logic.{
  BytesOfLength, Constr, DataCheck, IntBetween,
}
use contracts_library/smart_wallet/withdrawal_scripts/spending_window_logic.{
  SpendingWindowState,
}
use smart_wallet/smart_wallet
use smart_wallet/withdrawal_scripts/asset_allow_list
use smart_wallet/withdrawal_scripts/asset_deposit_allow_list
use smart_wallet/withdrawal_scripts/fee_cap
use smart_wallet/withdrawal_scripts/full_recipient_allow_list
use smart_wallet/withdrawal_scripts/lovelace_spending_limit
use smart_wallet/withdrawal_scripts/lovelace_spending_period_limit
use smart_wallet/withdrawal_scripts/recipient_datum_check
use smart_wallet/withdrawal_scripts/spending_window

// ---------------------------------------------------------------- fixtures

const tx_id =
  #"0000000000000000000000000000000000000000000000000000000000000000"

const wallet_hash = #"b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1"

const wallet_token = "wallet"

const settings_policy =
  #"c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1"

const settings_token = "settings"

const member = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

const admin_key = #"adadadadadadadadadadadadadadadadadadadadadadadadadadadad"

const token_policy = #"d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1"

/// Delegated script hashes.
const sw = #"51515151515151515151515151515151515151515151515151515151"

const spl = #"52525252525252525252525252525252525252525252525252525252"

const sl = #"53535353535353535353535353535353535353535353535353535353"

const adal = #"54545454545454545454545454545454545454545454545454545454"

const aal = #"55555555555555555555555555555555555555555555555555555555"

/// Two `fee_cap` instances (different caps, hence different hashes).
const fc = #"56565656565656565656565656565656565656565656565656565656"

const fc2 = #"57575757575757575757575757575757575757575757575757575757"

/// `fee_cap` cap.
const max_fee = 2_000_000

/// Two `recipient_datum_check` instances (different rules, hence different
/// hashes), and a `full_recipient_allow_list` instance.
const rdc = #"58585858585858585858585858585858585858585858585858585858"

const rdc2 = #"59595959595959595959595959595959595959595959595959595959"

const fral = #"5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a5a"

/// A third-party script the wallet pays into, and one it has no rule for.
const vault = #"e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1"

const unknown_script =
  #"e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2e2"

const ada = 1_000_000

const hour = 3_600_000

const day = 86_400_000

/// `lovelace_spending_limit` bound and `lovelace_spending_period_limit` budget.
const bound = 1_000_000

const max_spend = 10_000_000

fn seed() -> OutputReference {
  OutputReference { transaction_id: tx_id, output_index: 9 }
}

fn wallet_ref() -> OutputReference {
  OutputReference { transaction_id: tx_id, output_index: 0 }
}

fn nft_value(lovelace: Int) -> Assets {
  assets.from_lovelace(lovelace) |> assets.add(wallet_hash, wallet_token, 1)
}

/// An output at the wallet's script address. With an NFT-less `value` it is a
/// decoy / stray output sitting at the wallet credential.
fn wallet_out(
  value: Assets,
  spenders: Pairs<ScriptHash, Data>,
  depositors: Pairs<ScriptHash, Data>,
) -> Output {
  Output {
    address: from_script(wallet_hash),
    value,
    datum: InlineDatum(WalletDatum { spenders, depositors }),
    reference_script: None,
  }
}

fn wallet_in(output: Output) -> Input {
  Input { output_reference: wallet_ref(), output }
}

fn settings_input(members: List<VerificationKeyHash>, threshold: Int) -> Input {
  let config: Data = WalletConfig { members, threshold }
  Input {
    output_reference: OutputReference { transaction_id: tx_id, output_index: 7 },
    output: Output {
      address: from_script(settings_policy),
      value: assets.from_lovelace(2 * ada)
        |> assets.add(settings_policy, settings_token, 1),
      datum: InlineDatum(
        settings_types.SettingsDatum {
          current: config,
          next: None,
          next_apply: None,
        },
      ),
      reference_script: None,
    },
  }
}

fn seed_input() -> Input {
  Input {
    output_reference: seed(),
    output: Output {
      address: from_verification_key(admin_key),
      value: assets.from_lovelace(5 * ada),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

/// A transaction signed by the (single) member, with the 1-of-1 wallet config.
fn member_tx() -> Transaction {
  Transaction {
    ..placeholder,
    reference_inputs: [settings_input([member], 1)],
    extra_signatories: [member],
  }
}

fn admin_tx() -> Transaction {
  Transaction { ..placeholder, extra_signatories: [admin_key] }
}

fn window_state(last_upper: Int) -> Data {
  let state: Data = SpendingWindowState { last_upper }
  state
}

fn period_state(period: Int, acc_spend: Int) -> Data {
  let state: Data = SpendingPeriodState { period, acc_spend }
  state
}

fn unit() -> Data {
  let data: Data = 0
  data
}

fn register(hash: ScriptHash) -> Certificate {
  RegisterCredential { credential: Script(hash), deposit: Never }
}

fn unregister(hash: ScriptHash) -> Certificate {
  UnregisterCredential { credential: Script(hash), refund: Never }
}

// ------------------------------------------------------------- validators

fn core_spend(
  datum: WalletDatum,
  redeemer: SpendRedeemer,
  tx: Transaction,
) -> Bool {
  smart_wallet.smart_wallet.spend(
    seed(),
    settings_policy,
    settings_token,
    wallet_token,
    VerificationKey(admin_key),
    Some(datum),
    redeemer,
    wallet_ref(),
    tx,
  )
}

fn core_mint(out_ix: Int, tx: Transaction) -> Bool {
  smart_wallet.smart_wallet.mint(
    seed(),
    settings_policy,
    settings_token,
    wallet_token,
    VerificationKey(admin_key),
    Mint { out_ix },
    wallet_hash,
    tx,
  )
}

fn sw_withdraw(tx: Transaction) -> Bool {
  spending_window.spending_window.withdraw(
    Script(wallet_hash),
    wallet_token,
    hour,
    0,
    Script(sw),
    tx,
  )
}

fn spl_withdraw(tx: Transaction) -> Bool {
  lovelace_spending_period_limit.lovelace_spending_period_limit.withdraw(
    Script(wallet_hash),
    wallet_token,
    day,
    max_spend,
    0,
    Script(spl),
    tx,
  )
}

fn sl_withdraw(tx: Transaction) -> Bool {
  lovelace_spending_limit.lovelace_spending_limit.withdraw(
    Script(wallet_hash),
    wallet_token,
    bound,
    0,
    Script(sl),
    tx,
  )
}

fn sl_publish(certificate: Certificate, tx: Transaction) -> Bool {
  lovelace_spending_limit.lovelace_spending_limit.publish(
    Script(wallet_hash),
    wallet_token,
    bound,
    0,
    certificate,
    tx,
  )
}

fn aal_withdraw(tx: Transaction) -> Bool {
  asset_allow_list.asset_allow_list.withdraw(
    Script(wallet_hash),
    wallet_token,
    [],
    0,
    Script(aal),
    tx,
  )
}

fn adal_withdraw(tx: Transaction) -> Bool {
  asset_deposit_allow_list.asset_deposit_allow_list.withdraw(
    Script(wallet_hash),
    wallet_token,
    [],
    0,
    Script(adal),
    tx,
  )
}

// --------------------------------------------------------------- controls

test control_honest_spend_under_limit() {
  let datum = WalletDatum { spenders: [Pair(sl, unit())], depositors: [] }
  let tx = Transaction {
    ..member_tx(),
    inputs: [wallet_in(wallet_out(nft_value(100 * ada), datum.spenders, []))],
    outputs: [wallet_out(nft_value(99 * ada + 500_000), datum.spenders, [])],
    withdrawals: [Pair(Script(sl), 0)],
  }
  core_spend(datum, Spend, tx) && sl_withdraw(tx)
}

test control_honest_deposit() {
  let datum = WalletDatum { spenders: [Pair(sl, unit())], depositors: [] }
  let tx = Transaction {
    ..placeholder,
    inputs: [wallet_in(wallet_out(nft_value(10 * ada), datum.spenders, []))],
    outputs: [wallet_out(nft_value(11 * ada), datum.spenders, [])],
  }
  core_spend(datum, Deposit { out_ix: 0 }, tx)
}

test control_honest_mint() {
  let tx = Transaction {
    ..admin_tx(),
    inputs: [seed_input()],
    outputs: [wallet_out(nft_value(2 * ada), [], [])],
    mint: assets.from_asset(wallet_hash, wallet_token, 1),
  }
  core_mint(0, tx)
}

test control_honest_update_permissions() {
  let datum = WalletDatum { spenders: [], depositors: [] }
  let tx = Transaction {
    ..admin_tx(),
    inputs: [wallet_in(wallet_out(nft_value(10 * ada), [], []))],
    outputs: [wallet_out(nft_value(10 * ada), [], [])],
  }
  core_spend(datum, UpdatePermissions { out_ix: 0 }, tx)
}

test control_honest_period_spend() {
  let current = period_state(0, 0)
  let datum = WalletDatum { spenders: [Pair(spl, current)], depositors: [] }
  let tx = Transaction {
    ..member_tx(),
    inputs: [wallet_in(wallet_out(nft_value(100 * ada), datum.spenders, []))],
    outputs: [
      wallet_out(
        nft_value(90 * ada),
        [Pair(spl, period_state(101 * day, 10 * ada))],
        [],
      ),
    ],
    withdrawals: [Pair(Script(spl), 0)],
    validity_range: interval.between(100 * day + 1_000, 100 * day + 2_000),
  }
  core_spend(datum, Spend, tx) && spl_withdraw(tx)
}

// ------------------------------------------ 1. delegated state: decoy outputs

// Fixed: the NFT-less decoy is not the wallet UTxO, so `spending_window` reads
// `last_upper = 0` from the real continuation and rejects the second spend.
test decoy_output_cannot_spoof_spending_window_state() fail {
  let datum = WalletDatum {
    spenders: [Pair(sw, window_state(0))],
    depositors: [],
  }
  let tx = Transaction {
    ..member_tx(),
    inputs: [wallet_in(wallet_out(nft_value(100 * ada), datum.spenders, []))],
    outputs: [
      wallet_out(
        assets.from_lovelace(2 * ada),
        [Pair(sw, window_state(1_000_000))],
        [],
      ),
      wallet_out(nft_value(97 * ada), [Pair(sw, window_state(0))], []),
    ],
    withdrawals: [Pair(Script(sw), 0)],
    validity_range: interval.between(1_000_000, 2_000_000),
  }
  core_spend(datum, Spend, tx) && sw_withdraw(tx)
}

// Fixed: the decoy is not the wallet UTxO, so `lovelace_spending_period_limit` reads the
// real continuation's old accumulator and rejects the repeated budget.
test decoy_output_cannot_freeze_spending_period_state() fail {
  let datum = WalletDatum {
    spenders: [Pair(spl, period_state(0, 0))],
    depositors: [],
  }
  let tx = Transaction {
    ..member_tx(),
    inputs: [wallet_in(wallet_out(nft_value(100 * ada), datum.spenders, []))],
    outputs: [
      wallet_out(
        assets.from_lovelace(2 * ada),
        [Pair(spl, period_state(101 * day, 10 * ada))],
        [],
      ),
      wallet_out(nft_value(88 * ada), [Pair(spl, period_state(0, 0))], []),
    ],
    withdrawals: [Pair(Script(spl), 0)],
    validity_range: interval.between(100 * day + 1_000, 100 * day + 2_000),
  }
  core_spend(datum, Spend, tx) && spl_withdraw(tx)
}

// Fixed: the empty-spender decoy is not the wallet UTxO, so
// `own_withdrawal_removed` sees the spender still present in the real
// continuation and rejects the unregistration.
test unprivileged_deposit_cannot_unregister_spender() fail {
  let datum = WalletDatum { spenders: [Pair(sl, unit())], depositors: [] }
  let tx = Transaction {
    ..placeholder,
    inputs: [wallet_in(wallet_out(nft_value(10 * ada), datum.spenders, []))],
    outputs: [
      wallet_out(assets.from_lovelace(2 * ada), [], []),
      wallet_out(nft_value(10 * ada), datum.spenders, []),
    ],
    certificates: [unregister(sl)],
  }
  core_spend(datum, Deposit { out_ix: 1 }, tx) && sl_publish(unregister(sl), tx)
}

// ------------------------------------------- 2. spending_window: time bounds

// Fixed: the first spend records the validity upper bound, so the second spend
// cannot backdate its lower bound into the same instant.
test spending_window_rejects_backdated_burst() fail {
  let s0 = [Pair(sw, window_state(hour))]
  let upper = 3 * hour
  let s1 = [Pair(sw, window_state(upper))]
  let s2 = [Pair(sw, window_state(upper))]
  let tx1 = Transaction {
    ..member_tx(),
    inputs: [wallet_in(wallet_out(nft_value(100 * ada), s0, []))],
    outputs: [wallet_out(nft_value(99 * ada), s1, [])],
    withdrawals: [Pair(Script(sw), 0)],
    validity_range: interval.between(2 * hour, upper),
  }
  let tx2 = Transaction {
    ..tx1,
    inputs: [wallet_in(wallet_out(nft_value(99 * ada), s1, []))],
    outputs: [wallet_out(nft_value(98 * ada), s2, [])],
    validity_range: interval.between(upper, upper),
  }
  sw_withdraw(tx1) && sw_withdraw(tx2)
}

// Fixed: the recorded upper bound is capped at one window past the lower bound,
// so a far-future upper bound cannot lock the Spend path for years.
test spending_window_rejects_far_future_upper() fail {
  let s0 = [Pair(sw, window_state(0))]
  let upper = 100 * 365 * 24 * hour
  let s1 = [Pair(sw, window_state(upper))]
  let tx = Transaction {
    ..member_tx(),
    inputs: [wallet_in(wallet_out(nft_value(100 * ada), s0, []))],
    outputs: [wallet_out(nft_value(99 * ada), s1, [])],
    withdrawals: [Pair(Script(sw), 0)],
    validity_range: interval.between(2 * hour, upper),
  }
  sw_withdraw(tx)
}

// ------------------------------------ 3. lovelace_spending_period_limit: time bounds

// Fixed: both validity intervals span multiple periods, so neither can be
// charged to a single period and both spends are rejected.
test lovelace_spending_period_limit_rejects_historical_budgets() fail {
  let s0 = [Pair(spl, period_state(0, 0))]
  let s1 = [Pair(spl, period_state(51 * day, 10 * ada))]
  let s2 = [Pair(spl, period_state(61 * day, 10 * ada))]
  let upper = 100 * day + 1_000
  let tx1 = Transaction {
    ..member_tx(),
    inputs: [wallet_in(wallet_out(nft_value(100 * ada), s0, []))],
    outputs: [wallet_out(nft_value(90 * ada), s1, [])],
    withdrawals: [Pair(Script(spl), 0)],
    validity_range: interval.between(50 * day + 1, upper),
  }
  let tx2 = Transaction {
    ..tx1,
    inputs: [wallet_in(wallet_out(nft_value(90 * ada), s1, []))],
    outputs: [wallet_out(nft_value(80 * ada), s2, [])],
    validity_range: interval.between(60 * day + 1, upper),
  }
  spl_withdraw(tx1) && spl_withdraw(tx2)
}

// ------------------------------ 4. value accounting: stray wallet outputs

// Fixed: `lovelace_spending_limit` sums only the NFT-bearing continuation, so the 98 ADA
// moved to the NFT-less output are counted as outflow; the core also rejects the
// stray output outright.
test lovelace_spending_limit_counts_only_authenticated_continuation() fail {
  let datum = WalletDatum { spenders: [Pair(sl, unit())], depositors: [] }
  let tx = Transaction {
    ..member_tx(),
    inputs: [wallet_in(wallet_out(nft_value(100 * ada), datum.spenders, []))],
    outputs: [
      wallet_out(nft_value(2 * ada), datum.spenders, []),
      wallet_out(assets.from_lovelace(98 * ada), datum.spenders, []),
    ],
    withdrawals: [Pair(Script(sl), 0)],
  }
  core_spend(datum, Spend, tx) && sl_withdraw(tx)
}

// Fixed: the asset list sums only the NFT-bearing continuation, so the token
// moved to the stray output is seen as leaving the wallet; the core also rejects
// the stray output outright.
test asset_allow_list_counts_only_authenticated_continuation() fail {
  let datum = WalletDatum { spenders: [Pair(aal, unit())], depositors: [] }
  let tx = Transaction {
    ..member_tx(),
    inputs: [
      wallet_in(
        wallet_out(
          nft_value(10 * ada) |> assets.add(token_policy, "x", 1),
          datum.spenders,
          [],
        ),
      ),
    ],
    outputs: [
      wallet_out(nft_value(8 * ada), datum.spenders, []),
      wallet_out(
        assets.from_lovelace(2 * ada) |> assets.add(token_policy, "x", 1),
        datum.spenders,
        [],
      ),
    ],
    withdrawals: [Pair(Script(aal), 0)],
  }
  core_spend(datum, Spend, tx) && aal_withdraw(tx)
}

// Passes today: the stray output from the scenarios above can never be spent
// again (no NFT), so the "retained" funds are permanently locked.
test stray_wallet_output_is_unspendable() fail {
  let datum = WalletDatum { spenders: [], depositors: [] }
  let stray = wallet_out(assets.from_lovelace(98 * ada), [], [])
  let tx = Transaction {
    ..member_tx(),
    inputs: [wallet_in(stray)],
    outputs: [wallet_out(assets.from_lovelace(98 * ada), [], [])],
  }
  core_spend(datum, Spend, tx)
}

// ----------------------------------- 5. registration proves initialization

// KNOWN ISSUE: a legacy stake registration certificate needs no script
// witness, so `publish` never runs; the wallet only looks for the certificate
// and accepts an invalid initial `spending_window` state. A sound check must
// see a matching `Publish` redeemer.
test mint_requires_publish_execution() fail {
  let tx = Transaction {
    ..admin_tx(),
    inputs: [seed_input()],
    outputs: [wallet_out(nft_value(2 * ada), [Pair(sw, window_state(500))], [])],
    mint: assets.from_asset(wallet_hash, wallet_token, 1),
    certificates: [register(sw)],
    redeemers: [],
  }
  core_mint(0, tx)
}

// ------------------------------- 6. UpdatePermissions: only ADA top-ups

// Fixed: ADA may be topped up explicitly on an update; non-ADA assets must stay
// exactly unchanged.
test control_update_permissions_allows_ada_top_up() {
  let datum = WalletDatum { spenders: [], depositors: [] }
  let tx = Transaction {
    ..admin_tx(),
    inputs: [wallet_in(wallet_out(nft_value(10 * ada), [], []))],
    outputs: [wallet_out(nft_value(12 * ada), [], [])],
  }
  core_spend(datum, UpdatePermissions { out_ix: 0 }, tx)
}

test update_permissions_rejects_asset_top_up() fail {
  let datum = WalletDatum { spenders: [], depositors: [] }
  let tx = Transaction {
    ..admin_tx(),
    inputs: [wallet_in(wallet_out(nft_value(10 * ada), [], []))],
    outputs: [
      wallet_out(
        nft_value(10 * ada) |> assets.add(token_policy, "x", 1),
        [],
        [],
      ),
    ],
  }
  core_spend(datum, UpdatePermissions { out_ix: 0 }, tx)
}

test update_permissions_rejects_value_decrease() fail {
  let datum = WalletDatum { spenders: [], depositors: [] }
  let tx = Transaction {
    ..admin_tx(),
    inputs: [wallet_in(wallet_out(nft_value(10 * ada), [], []))],
    outputs: [wallet_out(nft_value(9 * ada), [], [])],
  }
  core_spend(datum, UpdatePermissions { out_ix: 0 }, tx)
}

// Fixed: like `Spend`, an update rejects a second, NFT-less output at the
// wallet credential; funds routed there could never be spent again.
test update_permissions_rejects_stray_wallet_output() fail {
  let datum = WalletDatum { spenders: [], depositors: [] }
  let tx = Transaction {
    ..admin_tx(),
    inputs: [wallet_in(wallet_out(nft_value(12 * ada), [], []))],
    outputs: [
      wallet_out(nft_value(12 * ada), [], []),
      wallet_out(assets.from_lovelace(2 * ada), [], []),
    ],
  }
  core_spend(datum, UpdatePermissions { out_ix: 0 }, tx)
}

test spend_rejects_stake_credential_change() fail {
  let datum = WalletDatum { spenders: [], depositors: [] }
  let tx = Transaction {
    ..member_tx(),
    inputs: [wallet_in(wallet_out(nft_value(100 * ada), [], []))],
    outputs: [
      Output {
        ..wallet_out(nft_value(100 * ada), [], []),
        address: Address {
          payment_credential: Script(wallet_hash),
          stake_credential: Some(Inline(VerificationKey(member))),
        },
      },
    ],
  }
  core_spend(datum, Spend, tx)
}

test update_permissions_rejects_reference_script() fail {
  let datum = WalletDatum { spenders: [], depositors: [] }
  let tx = Transaction {
    ..admin_tx(),
    inputs: [wallet_in(wallet_out(nft_value(10 * ada), [], []))],
    outputs: [
      Output {
        ..wallet_out(nft_value(10 * ada), [], []),
        reference_script: Some(token_policy),
      },
    ],
  }
  core_spend(datum, UpdatePermissions { out_ix: 0 }, tx)
}

// ---------------------------------------------- configuration validity

// Fixed: members are treated as a set, so the duplicate counts once.
test duplicate_members_count_once() fail {
  checks.members_signed([member, member], 2, [member])
}

// Fixed: duplicate keys are rejected at mint. The `Publish` redeemer is included
// so the rejection comes from the duplicate, not from missing publication.
test mint_rejects_duplicate_spender_keys() fail {
  let cert = register(sl)
  let tx = Transaction {
    ..admin_tx(),
    inputs: [seed_input()],
    outputs: [
      wallet_out(nft_value(2 * ada), [Pair(sl, unit()), Pair(sl, unit())], []),
    ],
    mint: assets.from_asset(wallet_hash, wallet_token, 1),
    certificates: [cert],
    redeemers: [Pair(Publish { at: 0, certificate: cert }, unit())],
  }
  core_mint(0, tx)
}

test mint_rejects_duplicate_depositor_keys() fail {
  let cert = register(adal)
  let tx = Transaction {
    ..admin_tx(),
    inputs: [seed_input()],
    outputs: [
      wallet_out(
        nft_value(2 * ada),
        [],
        [Pair(adal, unit()), Pair(adal, unit())],
      ),
    ],
    mint: assets.from_asset(wallet_hash, wallet_token, 1),
    certificates: [cert],
    redeemers: [Pair(Publish { at: 0, certificate: cert }, unit())],
  }
  core_mint(0, tx)
}

// Fixed: stateless scripts pin their canonical `Data = 0` on every spend.
// Fixed: the stateless depositor pins `Data = 0`, so an unprivileged depositor
// cannot replace it with arbitrary bytes.
test deposit_cannot_rewrite_stateless_depositor_data() fail {
  let datum = WalletDatum { spenders: [], depositors: [Pair(adal, unit())] }
  let junk: Data = #"deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef"
  let tx = Transaction {
    ..placeholder,
    inputs: [wallet_in(wallet_out(nft_value(10 * ada), [], datum.depositors))],
    outputs: [wallet_out(nft_value(11 * ada), [], [Pair(adal, junk)])],
    withdrawals: [Pair(Script(adal), 0)],
  }
  core_spend(datum, Deposit { out_ix: 0 }, tx) && adal_withdraw(tx)
}

test spend_rejects_stateless_spender_data_rewrite() fail {
  let datum = WalletDatum { spenders: [Pair(sl, unit())], depositors: [] }
  let junk: Data = #"deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef"
  let tx = Transaction {
    ..member_tx(),
    inputs: [wallet_in(wallet_out(nft_value(100 * ada), datum.spenders, []))],
    outputs: [wallet_out(nft_value(100 * ada), [Pair(sl, junk)], [])],
    withdrawals: [Pair(Script(sl), 0)],
  }
  core_spend(datum, Spend, tx) && sl_withdraw(tx)
}

// Passes today, contradicting `usage.md`: removing and re-adding a script in
// the same transaction cannot reset its state, since a hash present on both
// sides is "kept" and must carry byte-identical `Data`.
test update_cannot_reset_state_in_one_tx() fail {
  let datum = WalletDatum {
    spenders: [Pair(sw, window_state(5_000))],
    depositors: [],
  }
  let tx = Transaction {
    ..admin_tx(),
    inputs: [wallet_in(wallet_out(nft_value(10 * ada), datum.spenders, []))],
    outputs: [wallet_out(nft_value(10 * ada), [Pair(sw, window_state(0))], [])],
    certificates: [unregister(sw), register(sw)],
  }
  core_spend(datum, UpdatePermissions { out_ix: 0 }, tx)
}

// ------------------------- 7. UpdatePermissions: registration stays coherent
//
// A hash may sit in both `spenders` and `depositors`, backed by one stake
// credential. Dropping it from one map must not unregister that credential
// while the other map still requires it: the next withdrawal for it would be
// rejected by the ledger, bricking `Deposit` (or `Spend`). More generally,
// every hash in the new maps must still be registered once the transaction's
// certificates have been applied.

fn shared() -> WalletDatum {
  WalletDatum { spenders: [Pair(sl, unit())], depositors: [Pair(sl, unit())] }
}

fn update_tx(
  old: WalletDatum,
  new: WalletDatum,
  certificates: List<Certificate>,
) -> Transaction {
  Transaction {
    ..admin_tx(),
    inputs: [
      wallet_in(wallet_out(nft_value(10 * ada), old.spenders, old.depositors)),
    ],
    outputs: [wallet_out(nft_value(10 * ada), new.spenders, new.depositors)],
    certificates,
  }
}

// Dropping a shared hash from `spenders` keeps it in `depositors`, so its
// credential must stay registered: no unregistration is required.
test update_drop_shared_from_spenders_needs_no_unregister() {
  let new = WalletDatum { spenders: [], depositors: [Pair(sl, unit())] }
  core_spend(
    shared(),
    UpdatePermissions { out_ix: 0 },
    update_tx(shared(), new, []),
  )
}

test update_drop_shared_from_depositors_needs_no_unregister() {
  let new = WalletDatum { spenders: [Pair(sl, unit())], depositors: [] }
  core_spend(
    shared(),
    UpdatePermissions { out_ix: 0 },
    update_tx(shared(), new, []),
  )
}

// Unregistering it anyway would brick the map that still holds it.
test update_rejects_unregistering_hash_kept_in_other_map() fail {
  let new = WalletDatum { spenders: [], depositors: [Pair(sl, unit())] }
  core_spend(
    shared(),
    UpdatePermissions { out_ix: 0 },
    update_tx(shared(), new, [unregister(sl)]),
  )
}

// The same holds within one map: a kept hash must not be left unregistered.
test update_rejects_unregistering_kept_hash() fail {
  let datum = WalletDatum { spenders: [Pair(sl, unit())], depositors: [] }
  core_spend(
    datum,
    UpdatePermissions { out_ix: 0 },
    update_tx(datum, datum, [unregister(sl)]),
  )
}

// An added hash must not be unregistered again after its publication.
test update_rejects_unregistering_added_hash() fail {
  let old = WalletDatum { spenders: [], depositors: [] }
  let new = WalletDatum { spenders: [Pair(sl, unit())], depositors: [] }
  let cert = register(sl)
  let tx = Transaction {
    ..update_tx(old, new, [cert, unregister(sl)]),
    redeemers: [Pair(Publish { at: 0, certificate: cert }, unit())],
  }
  core_spend(old, UpdatePermissions { out_ix: 0 }, tx)
}

// Controls: dropping a hash from both maps still requires unregistering it, and
// a kept hash unregistered then re-registered ends registered, so it stays
// allowed (its `Data` must still be unchanged).
test update_drop_shared_from_both_requires_unregister() fail {
  let new = WalletDatum { spenders: [], depositors: [] }
  core_spend(
    shared(),
    UpdatePermissions { out_ix: 0 },
    update_tx(shared(), new, []),
  )
}

test control_update_drop_shared_from_both_with_unregister() {
  let new = WalletDatum { spenders: [], depositors: [] }
  core_spend(
    shared(),
    UpdatePermissions { out_ix: 0 },
    update_tx(shared(), new, [unregister(sl)]),
  )
}

test control_update_kept_hash_reregistered() {
  let datum = WalletDatum { spenders: [Pair(sl, unit())], depositors: [] }
  core_spend(
    datum,
    UpdatePermissions { out_ix: 0 },
    update_tx(datum, datum, [unregister(sl), register(sl)]),
  )
}

// Mint: a script published and then unregistered in the same transaction would
// leave the wallet born with a map entry it can never invoke.
test mint_rejects_unregistering_published_script() fail {
  let cert = register(sl)
  let tx = Transaction {
    ..admin_tx(),
    inputs: [seed_input()],
    outputs: [wallet_out(nft_value(2 * ada), [Pair(sl, unit())], [])],
    mint: assets.from_asset(wallet_hash, wallet_token, 1),
    certificates: [cert, unregister(sl)],
    redeemers: [Pair(Publish { at: 0, certificate: cert }, unit())],
  }
  core_mint(0, tx)
}

test control_mint_with_published_script() {
  let cert = register(sl)
  let tx = Transaction {
    ..admin_tx(),
    inputs: [seed_input()],
    outputs: [wallet_out(nft_value(2 * ada), [Pair(sl, unit())], [])],
    mint: assets.from_asset(wallet_hash, wallet_token, 1),
    certificates: [cert],
    redeemers: [Pair(Publish { at: 0, certificate: cert }, unit())],
  }
  core_mint(0, tx)
}

// ------------------------------------------------------- 8. fee_cap
//
// A quorum confined by other restrictions (e.g. a recipient list) could still
// burn the wallet's ADA through an inflated fee: the fee is not an output, and
// the ledger sets no upper bound on it. `fee_cap` caps it for every spend.

fn fc_withdraw(tx: Transaction) -> Bool {
  fee_cap.fee_cap.withdraw(
    Script(wallet_hash),
    wallet_token,
    max_fee,
    0,
    Script(fc),
    tx,
  )
}

fn fee_capped_spend(fee: Int) -> Transaction {
  let spenders = [Pair(fc, unit())]
  Transaction {
    ..member_tx(),
    inputs: [wallet_in(wallet_out(nft_value(100 * ada), spenders, []))],
    outputs: [wallet_out(nft_value(100 * ada - fee), spenders, [])],
    withdrawals: [Pair(Script(fc), 0)],
    fee,
  }
}

test control_fee_capped_spend_at_cap() {
  let tx = fee_capped_spend(max_fee)
  let datum = WalletDatum { spenders: [Pair(fc, unit())], depositors: [] }
  core_spend(datum, Spend, tx) && fc_withdraw(tx)
}

test fee_cap_rejects_burning_via_fee() fail {
  let tx = fee_capped_spend(50 * ada)
  let datum = WalletDatum { spenders: [Pair(fc, unit())], depositors: [] }
  core_spend(datum, Spend, tx) && fc_withdraw(tx)
}

// Raising the cap swaps the instance in a single UpdatePermissions: the old
// hash is removed (unregistered) and the new one added (published), so the
// wallet is never left without a fee cap.
test control_fee_cap_swapped_in_one_update() {
  let old = WalletDatum { spenders: [Pair(fc, unit())], depositors: [] }
  let new = WalletDatum { spenders: [Pair(fc2, unit())], depositors: [] }
  let cert = register(fc2)
  let tx = Transaction {
    ..update_tx(old, new, [unregister(fc), cert]),
    redeemers: [Pair(Publish { at: 1, certificate: cert }, unit())],
  }
  core_spend(old, UpdatePermissions { out_ix: 0 }, tx)
}

// ------------------ 9. re-adding a hash that is still in the other map
//
// A hash kept in one map stays registered, so adding it back to the other map
// cannot register it again on its own: the ledger rejects a duplicate
// registration. The transaction must unregister and re-register it, and the
// re-registration's `publish` validates the new entry's `Data`. The reference
// `publish` handlers therefore accept an unregistration that the same
// transaction undoes, and still reject one that leaves a listed script
// unregistered or that happens outside a wallet transaction.

fn adal_publish(certificate: Certificate, tx: Transaction) -> Bool {
  asset_deposit_allow_list.asset_deposit_allow_list.publish(
    Script(wallet_hash),
    wallet_token,
    [],
    0,
    certificate,
    tx,
  )
}

/// An update re-adding `hash` (already listed per `old`) to reach `new`, by
/// unregistering and re-registering it.
fn readd_tx(hash: ScriptHash, old: WalletDatum, new: WalletDatum) -> Transaction {
  let unreg = unregister(hash)
  let reg = register(hash)
  Transaction {
    ..update_tx(old, new, [unreg, reg]),
    redeemers: [
      Pair(Publish { at: 0, certificate: unreg }, unit()),
      Pair(Publish { at: 1, certificate: reg }, unit()),
    ],
  }
}

test update_readds_shared_hash_to_spenders() {
  let old = WalletDatum { spenders: [], depositors: [Pair(sl, unit())] }
  let new = WalletDatum {
    spenders: [Pair(sl, unit())],
    depositors: [Pair(sl, unit())],
  }
  let tx = readd_tx(sl, old, new)
  and {
    core_spend(old, UpdatePermissions { out_ix: 0 }, tx),
    sl_publish(unregister(sl), tx),
    sl_publish(register(sl), tx),
  }
}

test update_readds_shared_hash_to_depositors() {
  let old = WalletDatum { spenders: [Pair(adal, unit())], depositors: [] }
  let new = WalletDatum {
    spenders: [Pair(adal, unit())],
    depositors: [Pair(adal, unit())],
  }
  let tx = readd_tx(adal, old, new)
  and {
    core_spend(old, UpdatePermissions { out_ix: 0 }, tx),
    adal_publish(unregister(adal), tx),
    adal_publish(register(adal), tx),
  }
}

// Controls: a listed script left unregistered is still refused, and so is an
// unregister-and-re-register outside a wallet transaction.
test publish_rejects_unregistering_listed_script() fail {
  let datum = WalletDatum { spenders: [Pair(sl, unit())], depositors: [] }
  sl_publish(unregister(sl), update_tx(datum, datum, [unregister(sl)]))
}

test publish_rejects_out_of_band_unregister_reregister() fail {
  let tx = Transaction {
    ..placeholder,
    certificates: [unregister(sl), register(sl)],
  }
  sl_publish(unregister(sl), tx)
}

// ------------------------------------------- 10. recipient_datum_check
//
// A payout to a third-party script under a datum that script never accepts
// locks the funds for good. `recipient_datum_check` pins the datum of payouts
// to the scripts it lists; payouts to scripts it does not list are untouched,
// so a recipient allow-list is what forbids those.

/// The vault's datum: `VaultDatum { owner: ByteArray, unlock: Int }`.
type VaultDatum {
  owner: ByteArray,
  unlock: Int,
}

fn vault_rules() -> Pairs<Credential, DataCheck> {
  [
    Pair(
      Script(vault),
      Constr { index: 0, fields: [BytesOfLength(28), IntBetween(0, 1_000)] },
    ),
  ]
}

fn rdc_withdraw(tx: Transaction) -> Bool {
  recipient_datum_check.recipient_datum_check.withdraw(
    Script(wallet_hash),
    wallet_token,
    vault_rules(),
    0,
    Script(rdc),
    tx,
  )
}

fn rdc_publish(
  rules: Pairs<Credential, DataCheck>,
  certificate: Certificate,
  tx: Transaction,
) -> Bool {
  recipient_datum_check.recipient_datum_check.publish(
    Script(wallet_hash),
    wallet_token,
    rules,
    0,
    certificate,
    tx,
  )
}

fn fral_withdraw(tx: Transaction) -> Bool {
  full_recipient_allow_list.full_recipient_allow_list.withdraw(
    Script(wallet_hash),
    wallet_token,
    [from_script(vault)],
    0,
    Script(fral),
    tx,
  )
}

fn vault_datum(unlock: Int) -> Datum {
  let raw: Data = VaultDatum { owner: member, unlock }
  InlineDatum(raw)
}

/// A wallet spend paying 10 ADA to `recipient` under `datum`, with the given
/// delegated spenders invoked.
fn pay_script(
  spenders: Pairs<ScriptHash, Data>,
  recipient: Address,
  datum: Datum,
) -> Transaction {
  Transaction {
    ..member_tx(),
    inputs: [wallet_in(wallet_out(nft_value(100 * ada), spenders, []))],
    outputs: [
      wallet_out(nft_value(90 * ada), spenders, []),
      Output {
        address: recipient,
        value: assets.from_lovelace(10 * ada),
        datum,
        reference_script: None,
      },
    ],
    withdrawals: list.map(spenders, fn(p) { Pair(Script(p.1st), 0) }),
  }
}

fn rdc_datum() -> WalletDatum {
  WalletDatum { spenders: [Pair(rdc, unit())], depositors: [] }
}

test control_pay_vault_with_valid_datum() {
  let tx = pay_script(rdc_datum().spenders, from_script(vault), vault_datum(5))
  core_spend(rdc_datum(), Spend, tx) && rdc_withdraw(tx)
}

test recipient_datum_rejects_out_of_range_datum() fail {
  let tx = pay_script(
    rdc_datum().spenders,
    from_script(vault),
    vault_datum(5_000),
  )
  core_spend(rdc_datum(), Spend, tx) && rdc_withdraw(tx)
}

test recipient_datum_rejects_missing_datum() fail {
  let tx = pay_script(rdc_datum().spenders, from_script(vault), NoDatum)
  core_spend(rdc_datum(), Spend, tx) && rdc_withdraw(tx)
}

/// A datum hash hides the value, so even a hash of a valid datum is refused.
test recipient_datum_rejects_datum_hash() fail {
  let tx = pay_script(
    rdc_datum().spenders,
    from_script(vault),
    DatumHash(#"abcd"),
  )
  core_spend(rdc_datum(), Spend, tx) && rdc_withdraw(tx)
}

/// Re-pointing the payout's stake credential does not escape the rule: rules
/// match on the payment credential.
test recipient_datum_rejects_restaked_vault_address() fail {
  let address = Address {
    payment_credential: Script(vault),
    stake_credential: Some(Inline(VerificationKey(member))),
  }
  let tx = pay_script(rdc_datum().spenders, address, vault_datum(5_000))
  core_spend(rdc_datum(), Spend, tx) && rdc_withdraw(tx)
}

/// Leaving the check out of the transaction is not an escape: the core wallet
/// requires every listed spender to be invoked.
test recipient_datum_cannot_be_skipped() fail {
  let tx = Transaction {
    ..pay_script(rdc_datum().spenders, from_script(vault), vault_datum(5_000)),
    withdrawals: [],
  }
  core_spend(rdc_datum(), Spend, tx)
}

/// Limitation: a script with no rule is not checked at all, so a quorum can
/// still strand funds there.
test control_unlisted_script_is_unconstrained() {
  let tx = pay_script(
    rdc_datum().spenders,
    from_script(unknown_script),
    NoDatum,
  )
  core_spend(rdc_datum(), Spend, tx) && rdc_withdraw(tx)
}

/// ...which a recipient allow-list listing only the vault closes.
test recipient_datum_with_allow_list_rejects_unlisted_script() fail {
  let datum = WalletDatum {
    spenders: [Pair(rdc, unit()), Pair(fral, unit())],
    depositors: [],
  }
  let tx = pay_script(datum.spenders, from_script(unknown_script), NoDatum)
  and {
    core_spend(datum, Spend, tx),
    rdc_withdraw(tx),
    fral_withdraw(tx),
  }
}

test control_recipient_datum_with_allow_list_pays_vault() {
  let datum = WalletDatum {
    spenders: [Pair(rdc, unit()), Pair(fral, unit())],
    depositors: [],
  }
  let tx = pay_script(datum.spenders, from_script(vault), vault_datum(5))
  and {
    core_spend(datum, Spend, tx),
    rdc_withdraw(tx),
    fral_withdraw(tx),
  }
}

/// Adding the script requires its `publish` to accept the rules: an
/// unsatisfiable rule is refused at registration, before it can block payouts.
test recipient_datum_refuses_unsatisfiable_rules_on_add() {
  let old = WalletDatum { spenders: [], depositors: [] }
  let cert = register(rdc)
  let tx = Transaction {
    ..update_tx(old, rdc_datum(), [cert]),
    redeemers: [Pair(Publish { at: 0, certificate: cert }, unit())],
  }
  and {
    core_spend(old, UpdatePermissions { out_ix: 0 }, tx),
    rdc_publish(vault_rules(), cert, tx),
    !rdc_publish([Pair(Script(vault), IntBetween(1, 0))], cert, tx),
  }
}

/// Changing the rules swaps the instance in a single UpdatePermissions: the
/// old hash is unregistered and the new one published, so payouts are never
/// unchecked in between.
test control_recipient_datum_swapped_in_one_update() {
  let new = WalletDatum { spenders: [Pair(rdc2, unit())], depositors: [] }
  let cert = register(rdc2)
  let tx = Transaction {
    ..update_tx(rdc_datum(), new, [unregister(rdc), cert]),
    redeemers: [Pair(Publish { at: 1, certificate: cert }, unit())],
  }
  core_spend(rdc_datum(), UpdatePermissions { out_ix: 0 }, tx)
}
