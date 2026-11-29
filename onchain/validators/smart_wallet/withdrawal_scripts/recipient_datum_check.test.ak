use aiken/crypto.{ScriptHash}
use cardano/address.{Address, Credential, Script, from_script}
use cardano/assets
use cardano/certificate.{Certificate, RegisterCredential}
use cardano/transaction.{
  Datum, InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
  placeholder,
}
use contracts_library/smart_wallet/types.{WalletDatum}
use contracts_library/smart_wallet/withdrawal_scripts/recipient_datum_logic.{
  Anything, BytesOfLength, Constr, DataCheck, IntBetween,
}
use smart_wallet/withdrawal_scripts/recipient_datum_check

const a = #"11111111111111111111111111111111111111111111111111111111"

const b = #"22222222222222222222222222222222222222222222222222222222"

const vault = #"33333333333333333333333333333333333333333333333333333333"

const owner = #"55555555555555555555555555555555555555555555555555555555"

const tx_id =
  #"0000000000000000000000000000000000000000000000000000000000000000"

const wallet_token = "wallet"

type VaultDatum {
  owner: ByteArray,
  unlock: Int,
}

fn nft() -> assets.Assets {
  assets.from_asset(b, wallet_token, 1)
}

fn rules() -> Pairs<Credential, DataCheck> {
  [
    Pair(
      Script(vault),
      Constr { index: 0, fields: [BytesOfLength(28), IntBetween(0, 1_000)] },
    ),
  ]
}

fn publish(
  rules: Pairs<Credential, DataCheck>,
  certificate: Certificate,
  tx: Transaction,
) -> Bool {
  let redeemer: Data = 0
  recipient_datum_check.recipient_datum_check.publish(
    Script(b),
    wallet_token,
    rules,
    redeemer,
    certificate,
    tx,
  )
}

fn withdraw(tx: Transaction) -> Bool {
  recipient_datum_check.recipient_datum_check.withdraw(
    Script(b),
    wallet_token,
    rules(),
    0,
    Script(a),
    tx,
  )
}

fn wallet_output(spenders: Pairs<ScriptHash, Data>) -> Output {
  Output {
    address: from_script(b),
    value: nft(),
    datum: InlineDatum(WalletDatum { spenders, depositors: [] }),
    reference_script: None,
  }
}

fn wallet_input(spenders: Pairs<ScriptHash, Data>) -> Input {
  Input {
    output_reference: OutputReference { transaction_id: tx_id, output_index: 0 },
    output: wallet_output(spenders),
  }
}

fn register_tx() -> Transaction {
  let data: Data = 0
  Transaction {
    ..placeholder,
    inputs: [wallet_input([Pair(a, data)])],
    outputs: [wallet_output([Pair(a, data)])],
  }
}

fn payout(address: Address, datum: Datum) -> Output {
  Output {
    address,
    value: assets.from_lovelace(2_000_000),
    datum,
    reference_script: None,
  }
}

fn spend_tx(datum: Datum) -> Transaction {
  let data: Data = 0
  Transaction {
    ..placeholder,
    inputs: [wallet_input([Pair(a, data)])],
    outputs: [wallet_output([Pair(a, data)]), payout(from_script(vault), datum)],
  }
}

fn vault_datum(unlock: Int) -> Datum {
  let raw: Data = VaultDatum { owner, unlock }
  InlineDatum(raw)
}

// ---------------------------------------------------------------- publish

test publish_registers_with_valid_rules() {
  publish(
    rules(),
    RegisterCredential { credential: Script(a), deposit: Never },
    register_tx(),
  )
}

test publish_rejects_duplicate_rules() {
  !publish(
    [Pair(Script(vault), Anything), Pair(Script(vault), Anything)],
    RegisterCredential { credential: Script(a), deposit: Never },
    register_tx(),
  )
}

test publish_rejects_rule_on_wallet() {
  !publish(
    [Pair(Script(b), Anything)],
    RegisterCredential { credential: Script(a), deposit: Never },
    register_tx(),
  )
}

test publish_rejects_unsatisfiable_rule() {
  !publish(
    [Pair(Script(vault), Constr { index: 0, fields: [IntBetween(5, 4)] })],
    RegisterCredential { credential: Script(a), deposit: Never },
    register_tx(),
  )
}

/// Registration also requires the canonical stateless marker.
test publish_rejects_non_canonical_data() {
  let data: Data = 1
  !publish(
    rules(),
    RegisterCredential { credential: Script(a), deposit: Never },
    Transaction {
      ..placeholder,
      inputs: [wallet_input([Pair(a, data)])],
      outputs: [wallet_output([Pair(a, data)])],
    },
  )
}

// ---------------------------------------------------------------- withdraw

test withdraw_allows_well_formed_payout() {
  withdraw(spend_tx(vault_datum(10)))
}

test withdraw_rejects_out_of_range_payout() {
  !withdraw(spend_tx(vault_datum(10_000)))
}

test withdraw_rejects_payout_without_datum() {
  !withdraw(spend_tx(NoDatum))
}

test withdraw_rejects_rewritten_own_data() {
  let marker: Data = 0
  let rewritten: Data = 1
  !withdraw(
    Transaction {
      ..placeholder,
      inputs: [wallet_input([Pair(a, marker)])],
      outputs: [
        wallet_output([Pair(a, rewritten)]),
        payout(from_script(vault), vault_datum(10)),
      ],
    },
  )
}
