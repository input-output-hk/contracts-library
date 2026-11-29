use aiken/crypto.{ScriptHash}
use cardano/address.{Script, from_script}
use cardano/assets
use cardano/certificate.{Certificate, RegisterCredential}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/smart_wallet/types.{WalletDatum}
use smart_wallet/withdrawal_scripts/fee_cap

const a = #"11111111111111111111111111111111111111111111111111111111"

const b = #"22222222222222222222222222222222222222222222222222222222"

const tx_id =
  #"0000000000000000000000000000000000000000000000000000000000000000"

const wallet_token = "wallet"

const cap = 2_000_000

fn nft() -> assets.Assets {
  assets.from_asset(b, wallet_token, 1)
}

fn stateless() -> Pairs<ScriptHash, Data> {
  let data: Data = 0
  [Pair(a, data)]
}

fn publish(max_fee: Int, certificate: Certificate, tx: Transaction) -> Bool {
  let redeemer: Data = 0
  fee_cap.fee_cap.publish(
    Script(b),
    wallet_token,
    max_fee,
    redeemer,
    certificate,
    tx,
  )
}

fn withdraw(tx: Transaction) -> Bool {
  fee_cap.fee_cap.withdraw(Script(b), wallet_token, cap, 0, Script(a), tx)
}

fn wallet_output(spenders: Pairs<ScriptHash, Data>) -> Output {
  Output {
    address: from_script(b),
    value: nft(),
    datum: InlineDatum(WalletDatum { spenders, depositors: [] }),
    reference_script: None,
  }
}

fn register_tx(spenders: Pairs<ScriptHash, Data>) -> Transaction {
  Transaction { ..placeholder, outputs: [wallet_output(spenders)] }
}

fn spend_tx(fee: Int, out_spenders: Pairs<ScriptHash, Data>) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: OutputReference {
          transaction_id: tx_id,
          output_index: 0,
        },
        output: wallet_output(stateless()),
      },
    ],
    outputs: [wallet_output(out_spenders)],
    fee,
  }
}

fn register() -> Certificate {
  RegisterCredential { credential: Script(a), deposit: Never }
}

// ---------------------------------------------------------------- publish

test publish_accepts_canonical_data_and_positive_cap() {
  publish(cap, register(), register_tx(stateless()))
}

test publish_rejects_zero_cap() fail {
  publish(0, register(), register_tx(stateless()))
}

test publish_rejects_non_canonical_data() fail {
  let data: Data = 1
  publish(cap, register(), register_tx([Pair(a, data)]))
}

// ---------------------------------------------------------------- withdraw

test withdraw_accepts_fee_at_cap() {
  withdraw(spend_tx(cap, stateless()))
}

test withdraw_rejects_fee_above_cap() fail {
  withdraw(spend_tx(cap + 1, stateless()))
}

test withdraw_rejects_rewritten_data() fail {
  let data: Data = 1
  withdraw(spend_tx(0, [Pair(a, data)]))
}
