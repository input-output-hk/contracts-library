use aiken/fuzz
use cardano/address.{
  Address, Credential, Script, VerificationKey, from_script,
  from_verification_key, with_delegation_key,
}
use cardano/assets
use cardano/certificate.{
  RegisterDelegateRepresentative, UnregisterCredential,
  UnregisterDelegateRepresentative,
}
use cardano/governance.{NicePoll, ProposalProcedure}
use cardano/transaction.{
  Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use smart_wallet/withdrawal_scripts/hidden_outflow_logic.{
  CoveredOutflows, NoHiddenOutflows, outflows_guarded, script_funds_covered,
}

const wallet_hash = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const funder_key = #"11111111111111111111111111111111111111111111111111111111"

const recipient_key =
  #"22222222222222222222222222222222222222222222222222222222"

const stranger_key = #"33333333333333333333333333333333333333333333333333333333"

const stake_key = #"44444444444444444444444444444444444444444444444444444444"

const tx_id =
  #"0000000000000000000000000000000000000000000000000000000000000000"

const proposal_deposit = 100_000_000_000

fn utxo(address: Address, lovelace: Int) -> Output {
  Output {
    address,
    value: assets.from_lovelace(lovelace),
    datum: NoDatum,
    reference_script: None,
  }
}

fn input(index: Int, address: Address, lovelace: Int) -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: tx_id,
      output_index: index,
    },
    output: utxo(address, lovelace),
  }
}

fn wallet_input(index: Int, lovelace: Int) -> Input {
  input(index, from_script(wallet_hash), lovelace)
}

fn funder_input(lovelace: Int) -> Input {
  input(9, from_verification_key(funder_key), lovelace)
}

fn wallet_out(lovelace: Int) -> Output {
  utxo(from_script(wallet_hash), lovelace)
}

fn recipient_out(lovelace: Int) -> Output {
  utxo(from_verification_key(recipient_key), lovelace)
}

fn tx(inputs: List<Input>, outputs: List<Output>, fee: Int) -> Transaction {
  Transaction { ..placeholder, inputs, outputs, fee }
}

fn with_stranger_proposal(self: Transaction) -> Transaction {
  Transaction {
    ..self,
    proposal_procedures: [
      ProposalProcedure {
        deposit: proposal_deposit,
        return_address: VerificationKey(stranger_key),
        governance_action: NicePoll,
      },
    ],
  }
}

/// A proposal whose deposit a second, non-wallet input pays: the wallet's own
/// lovelace all goes to its continuation, a recipient, and the fee.
fn funded_proposal_tx() -> Transaction {
  tx(
    [wallet_input(0, 10_000_000), funder_input(proposal_deposit)],
    [wallet_out(5_000_000), recipient_out(4_800_000)],
    200_000,
  )
    |> with_stranger_proposal
}

/// A proposal whose deposit comes out of the wallet: the continuation is short
/// by exactly the deposit, which no output or fee accounts for.
fn wallet_funded_proposal_tx() -> Transaction {
  tx(
    [wallet_input(0, proposal_deposit + 10_000_000)],
    [wallet_out(5_000_000), recipient_out(4_800_000)],
    200_000,
  )
    |> with_stranger_proposal
}

// ------------------------------------------------- script_funds_covered

test covered_when_outputs_match_inputs() {
  script_funds_covered(
    tx([wallet_input(0, 10_000_000)], [wallet_out(10_000_000)], 0),
  )
}

test covered_counts_fee() {
  script_funds_covered(
    tx(
      [wallet_input(0, 10_000_000)],
      [wallet_out(5_000_000), recipient_out(4_800_000)],
      200_000,
    ),
  )
}

test not_covered_one_lovelace_short() {
  !script_funds_covered(
    tx(
      [wallet_input(0, 10_000_000)],
      [wallet_out(5_000_000), recipient_out(4_799_999)],
      200_000,
    ),
  )
}

test covered_sums_every_wallet_input() {
  !script_funds_covered(
    tx(
      [wallet_input(0, 6_000_000), wallet_input(1, 4_000_000)],
      [wallet_out(9_999_999)],
      0,
    ),
  )
}

/// Inputs are matched on payment credential alone, so a wallet UTxO under any
/// stake delegation still counts.
test covered_counts_wallet_input_with_stake() {
  !script_funds_covered(
    tx(
      [
        input(
          0,
          with_delegation_key(from_script(wallet_hash), stake_key),
          10_000_000,
        ),
      ],
      [],
      0,
    ),
  )
}

/// Only script-held inputs need covering: a key-held input may fund anything,
/// including value that leaves outside `outputs`.
test covered_ignores_key_inputs() {
  script_funds_covered(
    tx([funder_input(proposal_deposit)], [], 0) |> with_stranger_proposal,
  )
}

test covered_accepts_externally_funded_proposal() {
  script_funds_covered(funded_proposal_tx())
}

test covered_rejects_wallet_funded_proposal() {
  !script_funds_covered(wallet_funded_proposal_tx())
}

/// A deposit the wallet pays is rejected even when another input brings more
/// value in, as long as that value is not returned to an output.
test covered_rejects_wallet_funded_drep_deposit() {
  !script_funds_covered(
    Transaction {
      ..tx(
        [wallet_input(0, 510_000_000), funder_input(1_000_000)],
        [wallet_out(10_000_000)],
        200_000,
      ),
      certificates: [
        RegisterDelegateRepresentative {
          delegate_representative: VerificationKey(stranger_key),
          deposit: 500_000_000,
        },
      ],
    },
  )
}

// ---------------------------------------- other script-held lovelace sources
//
// Any script's lovelace may be constrained by that script to reach certain
// outputs, so each one must be covered alongside the wallet's: otherwise both
// could count the same outputs (double satisfaction), leaving one of them free
// to pay a deposit refunded to anyone.

const other_wallet_hash =
  #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

fn other_script_input(lovelace: Int) -> Input {
  input(5, from_script(other_wallet_hash), lovelace)
}

fn other_script_out(lovelace: Int) -> Output {
  utxo(from_script(other_wallet_hash), lovelace)
}

/// Two wallets of one quorum, each allowed to pay the other. Only the second
/// wallet's continuation keeps its value, which both would count as cover,
/// while the first wallet's lovelace pays the stranger's proposal deposit.
test covered_rejects_two_wallets_sharing_cover() {
  !script_funds_covered(
    tx(
      [
        wallet_input(0, proposal_deposit + 2_000_000),
        other_script_input(proposal_deposit),
      ],
      [wallet_out(2_000_000), other_script_out(proposal_deposit)],
      0,
    )
      |> with_stranger_proposal,
  )
}

test covered_accepts_two_wallets_with_key_funded_proposal() {
  script_funds_covered(
    tx(
      [
        wallet_input(0, 10_000_000),
        other_script_input(20_000_000),
        funder_input(proposal_deposit + 1_000_000),
      ],
      [
        wallet_out(5_000_000),
        other_script_out(24_800_000),
        utxo(from_verification_key(funder_key), 1_000_000),
      ],
      200_000,
    )
      |> with_stranger_proposal,
  )
}

/// An order-like script input paying a permitted recipient: the payout cannot
/// cover both the order and the wallet.
test covered_rejects_script_input_funding_proposal() {
  !script_funds_covered(
    tx(
      [wallet_input(0, proposal_deposit), other_script_input(proposal_deposit)],
      [recipient_out(proposal_deposit)],
      0,
    )
      |> with_stranger_proposal,
  )
}

fn with_withdrawal(self: Transaction, credential: Credential, amount: Int) {
  Transaction { ..self, withdrawals: [Pair(credential, amount)] }
}

/// Script reward withdrawals are script-held lovelace too.
test covered_rejects_script_rewards_funding_proposal() {
  !script_funds_covered(
    tx([wallet_input(0, 10_000_000)], [wallet_out(10_000_000)], 0)
      |> with_withdrawal(Script(other_wallet_hash), proposal_deposit)
      |> with_stranger_proposal,
  )
}

test covered_accepts_key_rewards_funding_proposal() {
  script_funds_covered(
    tx([wallet_input(0, 10_000_000)], [wallet_out(10_000_000)], 0)
      |> with_withdrawal(VerificationKey(funder_key), proposal_deposit)
      |> with_stranger_proposal,
  )
}

/// The delegated withdraw-0 scripts run as zero-amount script withdrawals,
/// which add nothing to cover.
test covered_accepts_zero_script_withdrawal() {
  script_funds_covered(
    funded_proposal_tx() |> with_withdrawal(Script(other_wallet_hash), 0),
  )
}

/// The refund for unregistering a stake credential is not visible on-chain,
/// so a script's cannot be accounted for.
test covered_rejects_script_stake_unregistration() fail {
  script_funds_covered(
    Transaction {
      ..funded_proposal_tx(),
      certificates: [
        UnregisterCredential {
          credential: Script(other_wallet_hash),
          refund: Never,
        },
      ],
    },
  )
}

test covered_accepts_key_stake_unregistration() {
  script_funds_covered(
    Transaction {
      ..funded_proposal_tx(),
      certificates: [
        UnregisterCredential {
          credential: VerificationKey(funder_key),
          refund: Never,
        },
      ],
    },
  )
}

fn with_drep_refund(self: Transaction, drep: Credential) -> Transaction {
  Transaction {
    ..self,
    certificates: [
      UnregisterDelegateRepresentative {
        delegate_representative: drep,
        refund: proposal_deposit,
      },
    ],
  }
}

test covered_rejects_script_drep_refund_funding_proposal() {
  !script_funds_covered(
    tx([wallet_input(0, 10_000_000)], [wallet_out(10_000_000)], 0)
      |> with_drep_refund(Script(other_wallet_hash))
      |> with_stranger_proposal,
  )
}

test covered_accepts_key_drep_refund_funding_proposal() {
  script_funds_covered(
    tx([wallet_input(0, 10_000_000)], [wallet_out(10_000_000)], 0)
      |> with_drep_refund(VerificationKey(funder_key))
      |> with_stranger_proposal,
  )
}

/// For any wallet input and split of it between outputs and the fee, the
/// check holds exactly when nothing is missing.
test prop_covered_iff_no_shortfall(
  params via fuzz.tuple4(
    fuzz.int_between(0, 1_000_000_000),
    fuzz.int_between(0, 1_000_000_000),
    fuzz.int_between(0, 1_000_000_000),
    fuzz.int_between(-1_000_000, 1_000_000),
  ),
) {
  let (kept, paid, fee, delta) = params
  let wallet_in = kept + paid + fee + delta
  let self = tx(
    [wallet_input(0, wallet_in), funder_input(1_000_000_000)],
    [wallet_out(kept), recipient_out(paid)],
    fee,
  )
  script_funds_covered(self) == ( delta <= 0 )
}

// -------------------------------------------------------- outflows_guarded

test strict_rejects_externally_funded_proposal() {
  !outflows_guarded(funded_proposal_tx(), NoHiddenOutflows)
}

test covered_mode_accepts_externally_funded_proposal() {
  outflows_guarded(funded_proposal_tx(), CoveredOutflows)
}

test covered_mode_rejects_wallet_funded_proposal() {
  !outflows_guarded(wallet_funded_proposal_tx(), CoveredOutflows)
}

test strict_accepts_plain_spend() {
  outflows_guarded(
    tx([wallet_input(0, 10_000_000)], [wallet_out(9_800_000)], 200_000),
    NoHiddenOutflows,
  )
}
