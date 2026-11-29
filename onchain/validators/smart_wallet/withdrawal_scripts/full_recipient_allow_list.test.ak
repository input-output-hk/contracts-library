use aiken/crypto.{ScriptHash}
use cardano/address.{
  Address, Script, VerificationKey, from_script, from_verification_key,
  with_delegation_key,
}
use cardano/assets
use cardano/certificate.{Certificate, RegisterCredential}
use cardano/governance.{NicePoll, ProposalProcedure}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/smart_wallet/types.{WalletDatum}
use smart_wallet/withdrawal_scripts/full_recipient_allow_list

const a = #"11111111111111111111111111111111111111111111111111111111"

const b = #"22222222222222222222222222222222222222222222222222222222"

const recipient = #"33333333333333333333333333333333333333333333333333333333"

const stranger = #"44444444444444444444444444444444444444444444444444444444"

const stake = #"55555555555555555555555555555555555555555555555555555555"

const tx_id =
  #"0000000000000000000000000000000000000000000000000000000000000000"

const wallet_token = "wallet"

fn nft() -> assets.Assets {
  assets.from_asset(b, wallet_token, 1)
}

fn allowed() -> List<Address> {
  [from_verification_key(recipient)]
}

fn publish(certificate: Certificate, tx: Transaction) -> Bool {
  let redeemer: Data = 0
  full_recipient_allow_list.full_recipient_allow_list.publish(
    Script(b),
    wallet_token,
    allowed(),
    redeemer,
    certificate,
    tx,
  )
}

fn withdraw(allowed: List<Address>, tx: Transaction) -> Bool {
  full_recipient_allow_list.full_recipient_allow_list.withdraw(
    Script(b),
    wallet_token,
    allowed,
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

fn wallet_tx(spenders: Pairs<ScriptHash, Data>) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [wallet_input(spenders)],
    outputs: [wallet_output(spenders)],
  }
}

fn payout(address: Address) -> Output {
  Output {
    address,
    value: assets.from_lovelace(1_000_000),
    datum: NoDatum,
    reference_script: None,
  }
}

fn spend_tx(address: Address) -> Transaction {
  let data: Data = 0
  Transaction {
    ..placeholder,
    inputs: [wallet_input([Pair(a, data)])],
    outputs: [wallet_output([Pair(a, data)]), payout(address)],
  }
}

// ---------------------------------------------------------------- publish

test publish_register_script_credential() {
  let data: Data = 0
  let tx = wallet_tx([Pair(a, data)])
  publish(RegisterCredential { credential: Script(a), deposit: Never }, tx)
}

// ---------------------------------------------------------------- withdraw

test withdraw_allows_listed_recipient() {
  withdraw(allowed(), spend_tx(from_verification_key(recipient)))
}

test withdraw_rejects_unlisted_recipient() fail {
  withdraw(allowed(), spend_tx(from_verification_key(stranger)))
}

test withdraw_rejects_stake_variant_of_listed() fail {
  withdraw(
    allowed(),
    spend_tx(with_delegation_key(from_verification_key(recipient), stake)),
  )
}

test withdraw_continuation_only_passes() {
  let data: Data = 0
  withdraw(allowed(), wallet_tx([Pair(a, data)]))
}

/// A listed-recipient spend that also routes wallet funds to a stranger
/// through a governance proposal deposit (refunded to `return_address`), which
/// never appears in `outputs`.
test withdraw_rejects_proposal_deposit_to_stranger() fail {
  withdraw(
    allowed(),
    Transaction {
      ..spend_tx(from_verification_key(recipient)),
      proposal_procedures: [
        ProposalProcedure {
          deposit: 100_000_000_000,
          return_address: VerificationKey(stranger),
          governance_action: NicePoll,
        },
      ],
    },
  )
}
