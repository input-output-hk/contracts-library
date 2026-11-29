//// Smart wallet — the `recipient_datum_check` withdrawal script's logic:
//// constrain the datum attached to payouts sent to known script addresses, so
//// a spend cannot lock funds at a script under a datum that script can never
//// accept.
////
//// The wallet cannot know what an arbitrary recipient script expects, so the
//// expectation is supplied per recipient payment credential. There are two
//// layers, mirroring the `validate_datum` hook of the settings contract:
////
//// - [`payout_datums_valid`](#payout_datums_valid) takes the check as an Aiken
////   function. A consumer writing their own delegated script passes any
////   predicate, typically a typed `expect d: TheirDatum = raw` plus field
////   checks — the strongest option.
//// - [`DataCheck`](#DataCheck) is a small `Data`-encoded rule language (exact
////   value, one of several values, constructor shape, integer range, bytes
////   length), so the reference validator can be configured without writing
////   Aiken: see [`payouts_match_rules`](#payouts_match_rules).
////
//// Outputs at the wallet's own payment credential are exempt (the `Spend`
//// continuation is already checked by the core). Payouts to credentials with no
//// rule are unconstrained; pair with a recipient allow-list to also forbid
//// unknown recipients.

use aiken/builtin.{un_b_data, un_constr_data, un_i_data}
use aiken/collection/list
use aiken/collection/pairs
use aiken/primitive/bytearray
use cardano/address.{Address, Credential}
use cardano/transaction.{Datum, InlineDatum, Transaction}

/// A check on a `Data` value. Every check that does not hold rejects; a value
/// of the wrong kind (e.g. bytes where a constructor is expected) also
/// rejects, because the underlying builtins halt. There is deliberately no
/// disjunction over arbitrary checks, so halting and `False` mean the same
/// thing; use `OneOf` for alternatives over exact values.
pub type DataCheck {
  /// Any value.
  Anything
  /// Exactly this value.
  Equals(Data)
  /// Exactly one of these values.
  OneOf(List<Data>)
  /// A constructor with this index and exactly one check per field, in order.
  /// This pins both the shape (index and arity) and, recursively, the fields.
  Constr { index: Int, fields: List<DataCheck> }
  /// An integer in `[min, max]`.
  IntBetween { min: Int, max: Int }
  /// A byte string of exactly this length (e.g. 28 for a key or script hash).
  BytesOfLength(Int)
}

/// Whether `data` satisfies `check`. Halts (rejects) when `data` is not of the
/// kind `check` expects.
pub fn data_satisfies(data: Data, check: DataCheck) -> Bool {
  when check is {
    Anything -> True
    Equals(expected) -> data == expected
    OneOf(allowed) -> list.has(allowed, data)
    Constr { index, fields } -> {
      let constr = un_constr_data(data)
      constr.1st == index && fields_satisfy(constr.2nd, fields)
    }
    IntBetween { min, max } -> {
      let n = un_i_data(data)
      min <= n && n <= max
    }
    BytesOfLength(length) -> bytearray.length(un_b_data(data)) == length
  }
}

/// Each field satisfies its check, and there are exactly as many fields as
/// checks.
fn fields_satisfy(fields: List<Data>, checks: List<DataCheck>) -> Bool {
  when (fields, checks) is {
    ([], []) -> True
    ([field, ..rest_fields], [check, ..rest_checks]) ->
      data_satisfies(field, check) && fields_satisfy(rest_fields, rest_checks)
    _ -> False
  }
}

/// Whether a check can be satisfied by some value. An unsatisfiable check
/// (an empty `OneOf`, an `IntBetween` with `min > max`, a negative constructor
/// index or bytes length, at any depth) would reject every payout to its
/// credential, so it is refused up front.
pub fn check_valid(check: DataCheck) -> Bool {
  when check is {
    Anything -> True
    Equals(_) -> True
    OneOf(allowed) -> !list.is_empty(allowed)
    Constr { index, fields } -> index >= 0 && list.all(fields, check_valid)
    IntBetween { min, max } -> min <= max
    BytesOfLength(length) -> length >= 0
  }
}

/// Whether the rule set is usable: no payment credential is listed twice, no
/// rule targets the wallet itself (its outputs are exempt, so such a rule would
/// silently do nothing), and every check is satisfiable.
pub fn params_valid(
  wallet: Credential,
  rules: Pairs<Credential, DataCheck>,
) -> Bool {
  let keys = pairs.keys(rules)
  and {
    list.unique(keys) == keys,
    !list.has(keys, wallet),
    list.all(pairs.values(rules), check_valid),
  }
}

/// Every payout (an output whose payment credential differs from the wallet's)
/// satisfies `check`, given its address and datum. The hook for custom
/// delegated scripts.
pub fn payout_datums_valid(
  self: Transaction,
  wallet: Credential,
  check: fn(Address, Datum) -> Bool,
) -> Bool {
  list.all(
    self.outputs,
    fn(output) {
      output.address.payment_credential == wallet || check(
        output.address,
        output.datum,
      )
    },
  )
}

/// Every payout to a payment credential listed in `rules` carries an inline
/// datum satisfying that credential's `DataCheck`. A datum hash or a missing
/// datum is rejected for a listed credential: neither can be inspected, and a
/// hash whose preimage is unknown locks the output for good.
pub fn payouts_match_rules(
  self: Transaction,
  wallet: Credential,
  rules: Pairs<Credential, DataCheck>,
) -> Bool {
  payout_datums_valid(
    self,
    wallet,
    fn(address, datum) {
      when pairs.get_first(rules, address.payment_credential) is {
        None -> True
        Some(check) ->
          when datum is {
            InlineDatum(data) -> data_satisfies(data, check)
            _ -> False
          }
      }
    },
  )
}
