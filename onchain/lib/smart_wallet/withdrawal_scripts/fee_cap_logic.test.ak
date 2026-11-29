use aiken/fuzz
use cardano/transaction.{Transaction, placeholder}
use smart_wallet/withdrawal_scripts/fee_cap_logic.{fee_within_cap, params_valid}

const cap = 2_000_000

const twice_cap = 4_000_000

fn with_fee(fee: Int) -> Transaction {
  Transaction { ..placeholder, fee }
}

// ------------------------------------------------------------ params_valid

test params_accept_positive_cap() {
  params_valid(1)
}

test params_reject_zero_cap() {
  !params_valid(0)
}

test params_reject_negative_cap() {
  !params_valid(-1)
}

// ---------------------------------------------------------- fee_within_cap

test fee_at_cap_passes() {
  fee_within_cap(with_fee(cap), cap)
}

test fee_below_cap_passes() {
  fee_within_cap(with_fee(cap - 1), cap)
}

test fee_above_cap_rejected() {
  !fee_within_cap(with_fee(cap + 1), cap)
}

// -------------------------------------------------------------- properties

/// A fee passes exactly when it is at most the cap. The generator spans both
/// sides of the boundary, and the labels make sure each side is reached.
test prop_fee_passes_iff_within_cap(fee via fuzz.int_between(0, twice_cap)) {
  let within = fee <= cap
  fuzz.label(
    if within {
      @"within cap"
    } else {
      @"over cap"
    },
  )
  fee_within_cap(with_fee(fee), cap) == within
}
