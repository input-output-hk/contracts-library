//// Smart wallet — the `fee_cap` withdrawal script's logic: caps the fee of a
//// wallet spend.
////
//// The fee is the one outflow no output receives. It cannot be redirected — it
//// goes to the epoch's shared reward pot — but it can destroy wallet lovelace,
//// and the ledger sets no upper bound on it. A quorum confined by other
//// restrictions (a recipient list, an asset list) could therefore still burn
//// the wallet's ADA through the fee. Delegating `fee_cap` closes that for any
//// combination of restrictions.
////
//// The cap is a compile-time parameter, so each cap value is a distinct script
//// hash. Raising it (e.g. after protocol-parameter changes push real fees up)
//// is a single `UpdatePermissions` that removes the old instance and adds the
//// new one, leaving no window without a cap. Choose the cap with headroom over
//// the wallet's real spend fees: a cap below them blocks every spend.

use cardano/assets.{Lovelace}
use cardano/transaction.{Transaction}

/// Whether the cap is usable: a cap of zero or less would reject every spend.
pub fn params_valid(max_fee: Lovelace) -> Bool {
  max_fee > 0
}

/// The transaction fee is at most `max_fee` lovelace.
pub fn fee_within_cap(self: Transaction, max_fee: Lovelace) -> Bool {
  self.fee <= max_fee
}
