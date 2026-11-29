use aiken/crypto.{ScriptHash}
use aiken/interval
use cardano/address.{Credential, Script, from_script}
use cardano/assets.{Assets}
use cardano/certificate.{Certificate, RegisterCredential, UnregisterCredential}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/smart_wallet/types.{WalletDatum}
use contracts_library/smart_wallet/withdrawal_scripts/lovelace_spending_period_limit_logic.{
  SpendingPeriodState,
}
use smart_wallet/withdrawal_scripts/lovelace_spending_period_limit

const a = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const wallet_policy =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const tx_id =
  #"0000000000000000000000000000000000000000000000000000000000000000"

const wallet_token = "wallet"

fn nft() -> assets.Assets {
  assets.from_asset(wallet_policy, wallet_token, 1)
}

fn wallet_value(value: assets.Assets) -> assets.Assets {
  assets.merge(value, nft())
}

const interval_ms = 1_000

const max_spend = 100

fn state(period: Int, acc_spend: Int) -> SpendingPeriodState {
  SpendingPeriodState { period, acc_spend }
}

fn state_data(s: SpendingPeriodState) -> Data {
  let d: Data = s
  d
}

fn wallet_output_with(
  value: Assets,
  spenders: Pairs<ScriptHash, Data>,
) -> Output {
  Output {
    address: from_script(wallet_policy),
    value: wallet_value(value),
    datum: InlineDatum(WalletDatum { spenders, depositors: [] }),
    reference_script: None,
  }
}

fn wallet_output(value: Assets, period_state: SpendingPeriodState) -> Output {
  wallet_output_with(value, [Pair(a, state_data(period_state))])
}

fn wallet_input_with(value: Assets, spenders: Pairs<ScriptHash, Data>) -> Input {
  Input {
    output_reference: OutputReference { transaction_id: tx_id, output_index: 0 },
    output: wallet_output_with(value, spenders),
  }
}

fn wallet_input(value: Assets, period_state: SpendingPeriodState) -> Input {
  wallet_input_with(value, [Pair(a, state_data(period_state))])
}

fn publish(redeemer: Data, certificate: Certificate, tx: Transaction) -> Bool {
  lovelace_spending_period_limit.lovelace_spending_period_limit.publish(
    Script(wallet_policy),
    wallet_token,
    interval_ms,
    max_spend,
    redeemer,
    certificate,
    tx,
  )
}

fn withdraw(account: Credential, tx: Transaction) -> Bool {
  lovelace_spending_period_limit.lovelace_spending_period_limit.withdraw(
    Script(wallet_policy),
    wallet_token,
    interval_ms,
    max_spend,
    0,
    account,
    tx,
  )
}

// ---------------------------------------------------------------- publish

test publish_register_valid_initial_state() {
  publish(
    0,
    RegisterCredential { credential: Script(a), deposit: Never },
    Transaction {
      ..placeholder,
      outputs: [wallet_output(assets.zero, state(0, 0))],
    },
  )
}

test publish_register_rejects_bad_initial() fail {
  publish(
    0,
    RegisterCredential { credential: Script(a), deposit: Never },
    Transaction {
      ..placeholder,
      outputs: [wallet_output(assets.zero, state(0, 5))],
    },
  )
}

test publish_unregister_on_removal() {
  let tx = Transaction {
    ..placeholder,
    inputs: [wallet_input(assets.zero, state(0, 5))],
    outputs: [wallet_output_with(assets.zero, [])],
  }
  publish(0, UnregisterCredential { credential: Script(a), refund: Never }, tx)
}

test publish_unregister_rejects_when_kept() fail {
  let tx = Transaction {
    ..placeholder,
    inputs: [wallet_input(assets.zero, state(0, 5))],
    outputs: [wallet_output(assets.zero, state(0, 5))],
  }
  publish(0, UnregisterCredential { credential: Script(a), refund: Never }, tx)
}

// --------------------------------------------------------------- withdraw

test withdraw_same_period_under_cap() {
  let tx = Transaction {
    ..placeholder,
    inputs: [wallet_input(assets.from_lovelace(100), state(2000, 30))],
    outputs: [wallet_output(assets.from_lovelace(60), state(2000, 70))],
    validity_range: interval.between(1500, 1999),
  }
  withdraw(Script(a), tx)
}

test withdraw_rollover_resets() {
  let tx = Transaction {
    ..placeholder,
    inputs: [wallet_input(assets.from_lovelace(100), state(2000, 90))],
    outputs: [wallet_output(assets.from_lovelace(60), state(3000, 40))],
    validity_range: interval.between(2500, 2999),
  }
  withdraw(Script(a), tx)
}

test withdraw_over_cap_rejected() fail {
  let tx = Transaction {
    ..placeholder,
    inputs: [wallet_input(assets.from_lovelace(100), state(2000, 61))],
    outputs: [wallet_output(assets.from_lovelace(60), state(2000, 101))],
    validity_range: interval.between(1500, 1999),
  }
  withdraw(Script(a), tx)
}
