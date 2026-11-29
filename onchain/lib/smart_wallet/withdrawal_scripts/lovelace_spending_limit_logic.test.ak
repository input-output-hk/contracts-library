use aiken/fuzz
use cardano/address.{Script, from_script}
use cardano/assets
use cardano/transaction.{
  Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use smart_wallet/withdrawal_scripts/lovelace_spending_limit_logic.{
  lovelace_delta_below_bound, within_lovelace_spending_limit,
}

const wallet_policy =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const wallet_token = "wallet"

const tx_id =
  #"0000000000000000000000000000000000000000000000000000000000000000"

fn nft() -> assets.Assets {
  assets.from_asset(wallet_policy, wallet_token, 1)
}

fn wallet_input(value: assets.Assets) -> Input {
  Input {
    output_reference: OutputReference { transaction_id: tx_id, output_index: 0 },
    output: Output {
      address: from_script(wallet_policy),
      value: assets.merge(value, nft()),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

fn wallet_output(value: assets.Assets) -> Output {
  Output {
    address: from_script(wallet_policy),
    value: assets.merge(value, nft()),
    datum: NoDatum,
    reference_script: None,
  }
}

fn stray_output(value: assets.Assets) -> Output {
  Output {
    address: from_script(wallet_policy),
    value,
    datum: NoDatum,
    reference_script: None,
  }
}

// ------------------------------------------------------- lovelace_delta_below_bound

test delta_at_bound_rejected() fail {
  // 150 in - 100 out = 50, not strictly < 50.
  lovelace_delta_below_bound(
    assets.from_lovelace(150),
    assets.from_lovelace(100),
    50,
  )
}

// ---------------------------------------------------- within_lovelace_spending_limit

test within_limit_counts_authenticated_continuation_only() fail {
  // 98 ADA leave the authenticated wallet for an NFT-less stray output.
  Transaction {
    ..placeholder,
    inputs: [wallet_input(assets.from_lovelace(100_000_000))],
    outputs: [
      wallet_output(assets.from_lovelace(2_000_000)),
      stray_output(assets.from_lovelace(98_000_000)),
    ],
  }
    |> within_lovelace_spending_limit(
        Script(wallet_policy),
        wallet_token,
        1_000_000,
      )
}

test within_limit_under_bound() {
  Transaction {
    ..placeholder,
    inputs: [wallet_input(assets.from_lovelace(100_000_000))],
    outputs: [wallet_output(assets.from_lovelace(99_000_000))],
  }
    |> within_lovelace_spending_limit(
        Script(wallet_policy),
        wallet_token,
        2_000_000,
      )
}

// --------------------------------------------------------------- properties

fn lovelace_scenario() -> Fuzzer<(Int, Int, Int)> {
  fuzz.tuple3(
    fuzz.int_between(0, 1_000_000),
    fuzz.int_between(0, 1_000_000),
    fuzz.int_between(0, 1_000_000),
  )
}

test prop_delta_below_bound((input, output, bound) via lovelace_scenario()) {
  let expected = input - output < bound
  fuzz.label_if(@"below", expected)
  fuzz.label_if(@"not-below", !expected)
  lovelace_delta_below_bound(
    assets.from_lovelace(input),
    assets.from_lovelace(output),
    bound,
  ) == expected
}

test prop_within_lovelace_spending_limit(
  (input, output, bound) via lovelace_scenario(),
) {
  let tx = Transaction {
    ..placeholder,
    inputs: [wallet_input(assets.from_lovelace(input))],
    outputs: [wallet_output(assets.from_lovelace(output))],
  }
  within_lovelace_spending_limit(tx, Script(wallet_policy), wallet_token, bound) == (
    input - output < bound
  )
}
