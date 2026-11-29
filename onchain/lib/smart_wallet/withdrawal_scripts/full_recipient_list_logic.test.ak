use aiken/fuzz
use cardano/address.{
  Address, Script, VerificationKey, from_script, from_verification_key,
  with_delegation_key, with_delegation_script,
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
use cardano/transaction.{InlineDatum, NoDatum, Output, Transaction, placeholder}
use smart_wallet/types.{WalletDatum}
use smart_wallet/withdrawal_scripts/full_recipient_list_logic.{
  no_denied_recipients, only_allowed_recipients,
}

const wallet_policy =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const alice_key = #"11111111111111111111111111111111111111111111111111111111"

const bob_key = #"22222222222222222222222222222222222222222222222222222222"

const stake_key = #"33333333333333333333333333333333333333333333333333333333"

fn alice() -> Address {
  from_verification_key(alice_key)
}

fn bob() -> Address {
  from_verification_key(bob_key)
}

/// Alice's payment credential under a different stake delegation: a distinct
/// full address from `alice()`.
fn alice_with_stake() -> Address {
  with_delegation_key(from_verification_key(alice_key), stake_key)
}

/// The wallet address with a stake delegation: same payment credential as the
/// wallet, hence exempt from both checks.
fn wallet_address_with_stake() -> Address {
  with_delegation_script(from_script(wallet_policy), stake_key)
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
  only_allowed_recipients(tx, Script(wallet_policy), [alice()])
}

fn denied_payout(tx: Transaction) -> Bool {
  no_denied_recipients(tx, Script(wallet_policy), [alice()])
}

// ------------------------------------------------- only_allowed_recipients

test allow_allows_multiple_listed_payouts() {
  only_allowed_recipients(
    tx_with([wallet_output(), payout(alice()), payout(bob())]),
    Script(wallet_policy),
    [alice(), bob()],
  )
}

test allow_rejects_partially_listed_payouts() fail {
  allowed_payout(tx_with([wallet_output(), payout(alice()), payout(bob())]))
}

test allow_empty_list_rejects_any_payout() fail {
  only_allowed_recipients(
    tx_with([wallet_output(), payout(bob())]),
    Script(wallet_policy),
    [],
  )
}

test allow_continuation_only_passes() {
  allowed_payout(tx_with([wallet_output()]))
}

test allow_requires_exact_address() fail {
  allowed_payout(tx_with([wallet_output(), payout(alice_with_stake())]))
}

test allow_exempts_wallet_payment_credential() {
  allowed_payout(
    tx_with([wallet_output(), payout(wallet_address_with_stake())]),
  )
}

// -------------------------------------------------- no_denied_recipients

test deny_allows_unlisted_payout() {
  denied_payout(tx_with([wallet_output(), payout(bob())]))
}

test deny_empty_list_allows_any_payout() {
  no_denied_recipients(
    tx_with([wallet_output(), payout(alice())]),
    Script(wallet_policy),
    [],
  )
}

test deny_rejects_any_denied_payout() fail {
  denied_payout(tx_with([wallet_output(), payout(alice()), payout(bob())]))
}

test deny_matches_exact_address_only() {
  denied_payout(tx_with([wallet_output(), payout(alice_with_stake())]))
}

test deny_exempts_wallet_address() {
  no_denied_recipients(
    tx_with([wallet_output()]),
    Script(wallet_policy),
    [from_script(wallet_policy)],
  )
}

// --------------------------------------------------------------- properties

fn non_wallet_address() -> Fuzzer<Address> {
  fuzz.such_that(
    cardano_fuzz.address(),
    fn(address) { address.payment_credential != Script(wallet_policy) },
  )
}

test prop_allow_empty_rejects_payout(address via non_wallet_address()) {
  !only_allowed_recipients(
    tx_with([wallet_output(), payout(address)]),
    Script(wallet_policy),
    [],
  )
}

test prop_allow_listed_accepts(address via non_wallet_address()) {
  only_allowed_recipients(
    tx_with([wallet_output(), payout(address)]),
    Script(wallet_policy),
    [address],
  )
}

test prop_deny_listed_rejects(address via non_wallet_address()) {
  !no_denied_recipients(
    tx_with([wallet_output(), payout(address)]),
    Script(wallet_policy),
    [address],
  )
}

test prop_deny_empty_allows(address via non_wallet_address()) {
  no_denied_recipients(
    tx_with([wallet_output(), payout(address)]),
    Script(wallet_policy),
    [],
  )
}

// ------------------------------------------------------ hidden outflows
//
// Wallet lovelace can leave without appearing in `outputs`: as a governance
// proposal deposit (refunded to an arbitrary `return_address`), as a
// registration deposit (refunded to whoever later unregisters that
// credential), or as a treasury donation. A recipient list must reject these
// channels, otherwise it can be bypassed by a signing quorum.

const stranger_key = #"44444444444444444444444444444444444444444444444444444444"

const pool_id = #"55555555555555555555555555555555555555555555555555555555"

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
