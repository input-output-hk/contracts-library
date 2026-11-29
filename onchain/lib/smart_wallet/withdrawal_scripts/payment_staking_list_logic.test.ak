use aiken/collection/list
use aiken/fuzz
use cardano/address.{
  Address, Credential, Inline, Pointer, Script, VerificationKey, from_script,
}
use cardano/assets
use cardano/certificate.{
  Certificate, DelegateBlockProduction, DelegateCredential,
  RegisterAndDelegateCredential, RegisterCredential,
  RegisterDelegateRepresentative, RegisterStakePool, RetireStakePool,
  UnregisterCredential, UnregisterDelegateRepresentative,
}
use cardano/fuzz as cardano_fuzz
use cardano/governance.{NicePoll, ProposalProcedure}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use smart_wallet/types.{WalletDatum}
use smart_wallet/withdrawal_scripts/hidden_outflow_logic.{
  CoveredOutflows, NoHiddenOutflows,
}
use smart_wallet/withdrawal_scripts/payment_staking_list_logic.{
  no_denied_recipients, only_allowed_recipients,
}

const wallet_policy =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const payer1 = #"11111111111111111111111111111111111111111111111111111111"

const payer2 = #"22222222222222222222222222222222222222222222222222222222"

const payer3 = #"33333333333333333333333333333333333333333333333333333333"

const staker1 = #"44444444444444444444444444444444444444444444444444444444"

const staker2 = #"55555555555555555555555555555555555555555555555555555555"

fn address_with_stake(payment: Credential, stake: Credential) -> Address {
  Address { payment_credential: payment, stake_credential: Some(Inline(stake)) }
}

fn address_without_stake(payment: Credential) -> Address {
  Address { payment_credential: payment, stake_credential: None }
}

fn address_with_pointer_stake(payment: Credential) -> Address {
  Address {
    payment_credential: payment,
    stake_credential: Some(
      Pointer { slot_number: 1, transaction_index: 0, certificate_index: 0 },
    ),
  }
}

fn wallet_output() -> Output {
  Output {
    address: from_script(wallet_policy),
    value: assets.zero,
    datum: InlineDatum(WalletDatum { spenders: [], depositors: [] }),
    reference_script: None,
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

fn tx_with(outputs: List<Output>) -> Transaction {
  Transaction { ..placeholder, outputs }
}

fn allowed_payout(tx: Transaction) -> Bool {
  only_allowed_recipients(
    tx,
    Script(wallet_policy),
    [VerificationKey(payer1)],
    [VerificationKey(staker1)],
    NoHiddenOutflows,
  )
}

fn denied_payout(tx: Transaction) -> Bool {
  no_denied_recipients(
    tx,
    Script(wallet_policy),
    [VerificationKey(payer1)],
    [VerificationKey(staker1)],
    NoHiddenOutflows,
  )
}

// ------------------------------------------------- only_allowed_recipients

test allow_empty_allowed_payments_permits_any_payment() {
  only_allowed_recipients(
    tx_with(
      [
        wallet_output(),
        payout(
          address_with_stake(VerificationKey(payer2), VerificationKey(staker1)),
        ),
      ],
    ),
    Script(wallet_policy),
    [],
    [VerificationKey(staker1)],
    NoHiddenOutflows,
  )
}

test allow_empty_allowed_stakings_permits_any_staking() {
  only_allowed_recipients(
    tx_with(
      [
        wallet_output(),
        payout(
          address_with_stake(VerificationKey(payer1), VerificationKey(staker2)),
        ),
      ],
    ),
    Script(wallet_policy),
    [VerificationKey(payer1)],
    [],
    NoHiddenOutflows,
  )
}

test allow_empty_lists_permit_all() {
  only_allowed_recipients(
    tx_with(
      [
        wallet_output(),
        payout(
          address_with_stake(VerificationKey(payer2), VerificationKey(staker2)),
        ),
      ],
    ),
    Script(wallet_policy),
    [],
    [],
    NoHiddenOutflows,
  )
}

test allow_missing_staking_ok_when_stakings_empty() {
  only_allowed_recipients(
    tx_with(
      [wallet_output(), payout(address_without_stake(VerificationKey(payer1)))],
    ),
    Script(wallet_policy),
    [VerificationKey(payer1)],
    [],
    NoHiddenOutflows,
  )
}

test allow_matches_script_payment_credential() {
  only_allowed_recipients(
    tx_with(
      [
        wallet_output(),
        payout(address_with_stake(Script(payer3), VerificationKey(staker1))),
      ],
    ),
    Script(wallet_policy),
    [Script(payer3)],
    [VerificationKey(staker1)],
    NoHiddenOutflows,
  )
}

test allow_rejects_one_unlisted_payout() fail {
  allowed_payout(
    tx_with(
      [
        wallet_output(),
        payout(
          address_with_stake(VerificationKey(payer1), VerificationKey(staker1)),
        ),
        payout(
          address_with_stake(VerificationKey(payer2), VerificationKey(staker1)),
        ),
      ],
    ),
  )
}

// -------------------------------------------------- no_denied_recipients

test deny_allows_unlisted_payment_and_staking() {
  denied_payout(
    tx_with(
      [
        wallet_output(),
        payout(
          address_with_stake(VerificationKey(payer2), VerificationKey(staker2)),
        ),
      ],
    ),
  )
}

test deny_empty_denied_payments_permits_any_payment() {
  no_denied_recipients(
    tx_with(
      [
        wallet_output(),
        payout(
          address_with_stake(VerificationKey(payer1), VerificationKey(staker2)),
        ),
      ],
    ),
    Script(wallet_policy),
    [],
    [VerificationKey(staker1)],
    NoHiddenOutflows,
  )
}

test deny_empty_denied_stakings_permits_any_staking() {
  no_denied_recipients(
    tx_with(
      [
        wallet_output(),
        payout(
          address_with_stake(VerificationKey(payer2), VerificationKey(staker2)),
        ),
      ],
    ),
    Script(wallet_policy),
    [VerificationKey(payer1)],
    [],
    NoHiddenOutflows,
  )
}

test deny_empty_lists_permit_all() {
  no_denied_recipients(
    tx_with(
      [
        wallet_output(),
        payout(
          address_with_stake(VerificationKey(payer1), VerificationKey(staker1)),
        ),
      ],
    ),
    Script(wallet_policy),
    [],
    [],
    NoHiddenOutflows,
  )
}

test deny_missing_staking_credential_not_denied() {
  denied_payout(
    tx_with(
      [wallet_output(), payout(address_without_stake(VerificationKey(payer2)))],
    ),
  )
}

test deny_pointer_staking_credential_not_denied() {
  denied_payout(
    tx_with(
      [
        wallet_output(),
        payout(address_with_pointer_stake(VerificationKey(payer2))),
      ],
    ),
  )
}

test deny_wallet_output_exempt() {
  no_denied_recipients(
    tx_with([wallet_output()]),
    Script(wallet_policy),
    [Script(wallet_policy)],
    [VerificationKey(staker1)],
    NoHiddenOutflows,
  )
}

test deny_rejects_one_denied_payout() fail {
  denied_payout(
    tx_with(
      [
        wallet_output(),
        payout(
          address_with_stake(VerificationKey(payer2), VerificationKey(staker2)),
        ),
        payout(
          address_with_stake(VerificationKey(payer1), VerificationKey(staker2)),
        ),
      ],
    ),
  )
}

// --------------------------------------------------------------- properties

fn non_wallet_credential() -> Fuzzer<Credential> {
  fuzz.such_that(
    cardano_fuzz.credential(),
    fn(credential) { credential != Script(wallet_policy) },
  )
}

fn non_payer1_credential() -> Fuzzer<Credential> {
  fuzz.such_that(
    non_wallet_credential(),
    fn(credential) { credential != VerificationKey(payer1) },
  )
}

fn non_staker1_credential() -> Fuzzer<Credential> {
  fuzz.such_that(
    cardano_fuzz.credential(),
    fn(credential) { credential != VerificationKey(staker1) },
  )
}

test prop_empty_lists_allow_any(
  (payment, stake) via fuzz.tuple(
    non_wallet_credential(),
    cardano_fuzz.credential(),
  ),
) {
  only_allowed_recipients(
    tx_with([wallet_output(), payout(address_with_stake(payment, stake))]),
    Script(wallet_policy),
    [],
    [],
    NoHiddenOutflows,
  )
}

test prop_empty_lists_allow_without_stake(payment via non_wallet_credential()) {
  only_allowed_recipients(
    tx_with([wallet_output(), payout(address_without_stake(payment))]),
    Script(wallet_policy),
    [],
    [],
    NoHiddenOutflows,
  )
}

test prop_allow_listed_both(
  (payment, stake) via fuzz.tuple(
    non_wallet_credential(),
    cardano_fuzz.credential(),
  ),
) {
  only_allowed_recipients(
    tx_with([wallet_output(), payout(address_with_stake(payment, stake))]),
    Script(wallet_policy),
    [payment],
    [stake],
    NoHiddenOutflows,
  )
}

test prop_allow_rejects_unlisted_payment(
  (payment, stake) via fuzz.tuple(
    non_payer1_credential(),
    cardano_fuzz.credential(),
  ),
) {
  !only_allowed_recipients(
    tx_with([wallet_output(), payout(address_with_stake(payment, stake))]),
    Script(wallet_policy),
    [VerificationKey(payer1)],
    [stake],
    NoHiddenOutflows,
  )
}

test prop_allow_rejects_unlisted_staking(
  (payment, stake) via fuzz.tuple(
    fuzz.constant(VerificationKey(payer1)),
    non_staker1_credential(),
  ),
) {
  !only_allowed_recipients(
    tx_with([wallet_output(), payout(address_with_stake(payment, stake))]),
    Script(wallet_policy),
    [VerificationKey(payer1)],
    [VerificationKey(staker1)],
    NoHiddenOutflows,
  )
}

test prop_allow_rejects_missing_stake(payment via non_wallet_credential()) {
  !only_allowed_recipients(
    tx_with([wallet_output(), payout(address_without_stake(payment))]),
    Script(wallet_policy),
    [payment],
    [VerificationKey(staker1)],
    NoHiddenOutflows,
  )
}

test prop_allow_pointer_stake_counts_as_absent(
  payment via non_wallet_credential(),
) {
  !only_allowed_recipients(
    tx_with([wallet_output(), payout(address_with_pointer_stake(payment))]),
    Script(wallet_policy),
    [payment],
    [VerificationKey(staker1)],
    NoHiddenOutflows,
  )
}

test prop_deny_rejects_listed_payment(
  (payment, stake) via fuzz.tuple(
    non_wallet_credential(),
    cardano_fuzz.credential(),
  ),
) {
  !no_denied_recipients(
    tx_with([wallet_output(), payout(address_with_stake(payment, stake))]),
    Script(wallet_policy),
    [payment],
    [],
    NoHiddenOutflows,
  )
}

test prop_deny_rejects_listed_staking(
  (payment, stake) via fuzz.tuple(
    fuzz.constant(VerificationKey(payer1)),
    cardano_fuzz.credential(),
  ),
) {
  !no_denied_recipients(
    tx_with([wallet_output(), payout(address_with_stake(payment, stake))]),
    Script(wallet_policy),
    [],
    [stake],
    NoHiddenOutflows,
  )
}

test prop_wallet_payment_is_exempt(stake via cardano_fuzz.credential()) {
  only_allowed_recipients(
    tx_with(
      [
        wallet_output(),
        payout(address_with_stake(Script(wallet_policy), stake)),
      ],
    ),
    Script(wallet_policy),
    [VerificationKey(payer1)],
    [VerificationKey(staker1)],
    NoHiddenOutflows,
  )
}

// ------------------------------------------------------ hidden outflows
//
// Wallet lovelace can leave without appearing in `outputs`: as a governance
// proposal deposit (refunded to an arbitrary `return_address`), as a
// registration deposit (refunded to whoever later unregisters that
// credential), or as a treasury donation. A recipient list must reject these
// channels, otherwise it can be bypassed by a signing quorum.

const stranger_key = #"66666666666666666666666666666666666666666666666666666666"

const pool_id = #"77777777777777777777777777777777777777777777777777777777"

/// A continuation-only spend: accepted by every recipient list on its own.
fn clean_tx() -> Transaction {
  tx_with([wallet_output()])
}

fn with_proposal() -> Transaction {
  Transaction {
    ..clean_tx(),
    proposal_procedures: [
      ProposalProcedure {
        deposit: 100_000_000_000,
        return_address: VerificationKey(stranger_key),
        governance_action: NicePoll,
      },
    ],
  }
}

fn with_donation() -> Transaction {
  Transaction { ..clean_tx(), treasury_donation: Some(1_000_000_000) }
}

fn with_certificate(certificate: Certificate) -> Transaction {
  Transaction { ..clean_tx(), certificates: [certificate] }
}

fn with_stake_registration() -> Transaction {
  with_certificate(
    RegisterCredential {
      credential: VerificationKey(stranger_key),
      deposit: Never,
    },
  )
}

fn with_register_and_delegate() -> Transaction {
  with_certificate(
    RegisterAndDelegateCredential {
      credential: VerificationKey(stranger_key),
      delegate: DelegateBlockProduction { stake_pool: pool_id },
      deposit: 2_000_000,
    },
  )
}

fn with_drep_registration() -> Transaction {
  with_certificate(
    RegisterDelegateRepresentative {
      delegate_representative: VerificationKey(stranger_key),
      deposit: 500_000_000,
    },
  )
}

fn with_pool_registration() -> Transaction {
  with_certificate(RegisterStakePool { stake_pool: pool_id, vrf: stranger_key })
}

/// Certificates that take no deposit (or refund one into the tx) move no
/// wallet funds out of sight and stay allowed.
fn with_deposit_free_certificates() -> Transaction {
  Transaction {
    ..clean_tx(),
    certificates: [
      DelegateCredential {
        credential: VerificationKey(stranger_key),
        delegate: DelegateBlockProduction { stake_pool: pool_id },
      },
      UnregisterCredential {
        credential: VerificationKey(stranger_key),
        refund: Never,
      },
      UnregisterDelegateRepresentative {
        delegate_representative: VerificationKey(stranger_key),
        refund: 500_000_000,
      },
      RetireStakePool { stake_pool: pool_id, at_epoch: 1 },
    ],
  }
}

test allow_baseline_clean_tx_passes() {
  allowed_payout(clean_tx())
}

test allow_rejects_proposal_deposit() {
  !allowed_payout(with_proposal())
}

test allow_rejects_treasury_donation() {
  !allowed_payout(with_donation())
}

test allow_rejects_stake_registration_deposit() {
  !allowed_payout(with_stake_registration())
}

test allow_rejects_register_and_delegate_deposit() {
  !allowed_payout(with_register_and_delegate())
}

test allow_rejects_drep_registration_deposit() {
  !allowed_payout(with_drep_registration())
}

test allow_rejects_pool_registration_deposit() {
  !allowed_payout(with_pool_registration())
}

test allow_accepts_deposit_free_certificates() {
  allowed_payout(with_deposit_free_certificates())
}

test deny_baseline_clean_tx_passes() {
  denied_payout(clean_tx())
}

test deny_rejects_proposal_deposit() {
  !denied_payout(with_proposal())
}

test deny_rejects_treasury_donation() {
  !denied_payout(with_donation())
}

test deny_rejects_stake_registration_deposit() {
  !denied_payout(with_stake_registration())
}

test deny_rejects_register_and_delegate_deposit() {
  !denied_payout(with_register_and_delegate())
}

test deny_rejects_drep_registration_deposit() {
  !denied_payout(with_drep_registration())
}

test deny_rejects_pool_registration_deposit() {
  !denied_payout(with_pool_registration())
}

test deny_accepts_deposit_free_certificates() {
  denied_payout(with_deposit_free_certificates())
}

// ------------------------------------------------------ CoveredOutflows
//
// With `CoveredOutflows` the same channels are allowed, as long as the outputs
// and the fee cover the lovelace on the wallet's inputs: any deposit or
// donation must then come from the transaction's other inputs. The per-output
// check applies unchanged.

fn covered_allowed_payout(tx: Transaction) -> Bool {
  only_allowed_recipients(
    tx,
    Script(wallet_policy),
    [VerificationKey(payer1)],
    [VerificationKey(staker1)],
    CoveredOutflows,
  )
}

fn covered_denied_payout(tx: Transaction) -> Bool {
  no_denied_recipients(
    tx,
    Script(wallet_policy),
    [VerificationKey(payer1)],
    [VerificationKey(staker1)],
    CoveredOutflows,
  )
}

/// Adds a wallet input carrying more lovelace than all the outputs hold, so
/// the hidden outflow can only have come out of the wallet.
fn wallet_funded(self: Transaction) -> Transaction {
  let wallet_input = Input {
    output_reference: OutputReference {
      transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
      output_index: 0,
    },
    output: Output {
      ..wallet_output(),
      value: assets.from_lovelace(100_000_000_000),
    },
  }
  Transaction { ..self, inputs: [wallet_input, ..self.inputs] }
}

fn externally_funded_channels() -> List<Transaction> {
  [
    with_proposal(),
    with_donation(),
    with_stake_registration(),
    with_register_and_delegate(),
    with_drep_registration(),
    with_pool_registration(),
  ]
}

test covered_allow_accepts_externally_funded_outflows() {
  list.all(externally_funded_channels(), covered_allowed_payout)
}

test covered_allow_rejects_wallet_funded_outflows() {
  list.all(
    externally_funded_channels(),
    fn(tx) { !covered_allowed_payout(wallet_funded(tx)) },
  )
}

test covered_allow_still_rejects_unlisted_payout() {
  !covered_allowed_payout(
    Transaction {
      ..with_proposal(),
      outputs: [
        wallet_output(),
        payout(
          address_with_stake(VerificationKey(payer2), VerificationKey(staker1)),
        ),
      ],
    },
  )
}

test covered_deny_accepts_externally_funded_outflows() {
  list.all(externally_funded_channels(), covered_denied_payout)
}

test covered_deny_rejects_wallet_funded_outflows() {
  list.all(
    externally_funded_channels(),
    fn(tx) { !covered_denied_payout(wallet_funded(tx)) },
  )
}

test covered_deny_still_rejects_denied_payout() {
  !covered_denied_payout(
    Transaction {
      ..with_proposal(),
      outputs: [
        wallet_output(),
        payout(
          address_with_stake(VerificationKey(payer1), VerificationKey(staker2)),
        ),
      ],
    },
  )
}
