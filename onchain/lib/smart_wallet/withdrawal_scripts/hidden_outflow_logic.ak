//// Smart wallet — guard shared by the recipient-list withdrawal scripts.
////
//// A recipient list inspects `outputs`, but wallet lovelace can also leave a
//// transaction through its balance without appearing in any output:
////
//// - a governance proposal deposit, refunded to the proposal's arbitrary
////   `return_address`;
//// - a registration deposit (stake credential, DRep, stake pool), refunded to
////   whoever later unregisters or retires that credential;
//// - a treasury donation.
////
//// Any of these would let a signing quorum route funds to a party the list does
//// not permit. Each recipient list takes an `OutflowGuard` parameter choosing
//// how to close that gap:
////
//// - `NoHiddenOutflows` rejects every transaction that uses them. Certificates
////   that take no deposit (delegation, unregistration, DRep update, pool
////   retirement, committee actions) are left alone: a refund only adds value
////   to the transaction.
//// - `CoveredOutflows` allows them, provided the outputs and the fee cover all
////   script-held lovelace entering the transaction (the wallet's inputs and
////   any other script's). The deposits and donation are then funded by
////   key-held inputs, so the wallet can be batched with them.

use aiken/collection/list
use cardano/address.{Script}
use cardano/assets.{Lovelace}
use cardano/certificate.{
  Certificate, RegisterAndDelegateCredential, RegisterCredential,
  RegisterDelegateRepresentative, RegisterStakePool, UnregisterCredential,
  UnregisterDelegateRepresentative,
}
use cardano/transaction.{Transaction}

/// How a recipient list stops wallet lovelace from leaving outside `outputs`.
pub type OutflowGuard {
  /// Reject proposal procedures, treasury donations, and deposit-taking
  /// certificates outright.
  NoHiddenOutflows
  /// Allow them as long as `outputs` and the fee cover every script-held
  /// lovelace source, so key-held inputs fund them.
  CoveredOutflows
}

/// The recipient lists' balance guard, in the mode `guard` selects.
///
/// `CoveredOutflows` relies on the caller's per-output check: it counts every
/// output as cover, which is sound only when every output is at the wallet or
/// at a permitted recipient.
pub fn outflows_guarded(self: Transaction, guard: OutflowGuard) -> Bool {
  when guard is {
    NoHiddenOutflows -> no_hidden_outflows(self)
    CoveredOutflows -> script_funds_covered(self)
  }
}

/// No value leaves the transaction other than through `outputs` and the fee:
/// no proposal procedures, no treasury donation, and no deposit-taking
/// certificate.
pub fn no_hidden_outflows(self: Transaction) -> Bool {
  and {
    list.is_empty(self.proposal_procedures),
    self.treasury_donation == None,
    !list.any(self.certificates, takes_deposit),
  }
}

/// The lovelace on all outputs plus the fee is at least the lovelace that
/// script credentials bring into the transaction: their spent inputs (the
/// wallet's included), their reward withdrawals, and their DRep refunds. A
/// transaction that unregisters a script stake credential is rejected, since
/// the ledger does not expose that refund's amount.
///
/// Lovelace is fungible, so this does not track which input funded which
/// output, and it does not need to. When it holds, every script's lovelace,
/// the wallet's included, can be assigned to outputs and the fee, and every
/// deposit, proposal, and donation to key-held funds, which no script
/// constrains. Every output passes every recipient list in the transaction, so
/// the assignment respects them all; the resulting balances are those of a
/// transaction in which the key holders paid the hidden outflows.
///
/// Counting only the wallet's own inputs is not enough: a second script input
/// (another wallet, an order contract) could count the same outputs toward its
/// own requirements, leaving its funds free to pay a deposit refunded to anyone.
pub fn script_funds_covered(self: Transaction) -> Bool {
  let from_inputs = list.foldl(
    self.inputs,
    0,
    fn(input, acc) {
      when input.output.address.payment_credential is {
        Script(_) -> acc + assets.lovelace_of(input.output.value)
        _ -> acc
      }
    },
  )
  let from_withdrawals = list.foldl(
    self.withdrawals,
    0,
    fn(withdrawal, acc) {
      let Pair(credential, amount) = withdrawal
      when credential is {
        Script(_) -> acc + amount
        _ -> acc
      }
    },
  )
  let covered = list.foldl(
    self.outputs,
    self.fee,
    fn(output, acc) { acc + assets.lovelace_of(output.value) },
  )
  covered >= from_inputs + from_withdrawals + script_refunds(self.certificates)
}

/// The lovelace refunded to the transaction for script credentials. Halts when
/// a script stake credential is unregistered: its refund amount is not visible
/// on-chain.
fn script_refunds(certificates: List<Certificate>) -> Lovelace {
  list.foldl(
    certificates,
    0,
    fn(certificate, acc) {
      when certificate is {
        UnregisterCredential { credential: Script(_), .. } ->
          fail @"script stake unregistration refund is not visible"
        UnregisterDelegateRepresentative {
          delegate_representative: Script(_),
          refund,
        } -> acc + refund
        _ -> acc
      }
    },
  )
}

/// Whether a certificate locks a deposit taken from the transaction balance.
fn takes_deposit(certificate: Certificate) -> Bool {
  when certificate is {
    RegisterCredential { .. } -> True
    RegisterAndDelegateCredential { .. } -> True
    RegisterDelegateRepresentative { .. } -> True
    RegisterStakePool { .. } -> True
    _ -> False
  }
}
