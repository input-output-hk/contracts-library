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
//// not permit, so the recipient checks reject transactions that use them.
//// Certificates that take no deposit (delegation, unregistration, DRep update,
//// pool retirement, committee actions) are left alone: a refund only adds value
//// to the transaction.

use aiken/collection/list
use cardano/certificate.{
  Certificate, RegisterAndDelegateCredential, RegisterCredential,
  RegisterDelegateRepresentative, RegisterStakePool,
}
use cardano/transaction.{Transaction}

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
