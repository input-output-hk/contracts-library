//// Smart wallet — the `full_recipient_allow_list` and
//// `full_recipient_deny_list` withdrawal scripts' logic: constrain which
//// addresses may receive the wallet's funds.
////
//// Both checks match *full* addresses (payment and stake credential) and
//// exempt outputs at the wallet's payment credential, which stay under the
//// wallet's own control (e.g. the `Spend` continuation output). Both also
//// guard value leaving outside `outputs` (proposal and registration deposits,
//// treasury donations) in the mode their `OutflowGuard` selects; see
//// `hidden_outflow_logic`.

use aiken/collection/list
use cardano/address.{Address, Credential}
use cardano/transaction.{Transaction}
use smart_wallet/withdrawal_scripts/hidden_outflow_logic.{
  OutflowGuard, outflows_guarded,
}

/// Allow-list check: every payout address must be listed in `allowed` (an
/// empty list forbids any payout), and `guard` holds for value leaving outside
/// `outputs`.
pub fn only_allowed_recipients(
  self: Transaction,
  wallet: Credential,
  allowed: List<Address>,
  guard: OutflowGuard,
) -> Bool {
  outflows_guarded(self, guard) && (
    payout_addresses(self, wallet)
      |> list.all(fn(address) { list.has(allowed, address) })
  )
}

/// Deny-list check: no payout address may be listed in `denied` (an empty
/// list allows any payout), and `guard` holds for value leaving outside
/// `outputs`, where a denied party could still collect it as a deposit refund.
pub fn no_denied_recipients(
  self: Transaction,
  wallet: Credential,
  denied: List<Address>,
  guard: OutflowGuard,
) -> Bool {
  outflows_guarded(self, guard) && (
    payout_addresses(self, wallet)
      |> list.all(fn(address) { !list.has(denied, address) })
  )
}

/// The full addresses of outputs that receive the wallet's funds: every output
/// whose payment credential differs from the wallet's.
fn payout_addresses(self: Transaction, wallet: Credential) -> List<Address> {
  list.filter_map(
    self.outputs,
    fn(output) {
      if output.address.payment_credential == wallet {
        None
      } else {
        Some(output.address)
      }
    },
  )
}
