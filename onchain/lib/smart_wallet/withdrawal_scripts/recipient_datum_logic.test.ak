use aiken/builtin
use aiken/collection/list
use aiken/fuzz
use cardano/address.{
  Address, Credential, Inline, Script, VerificationKey, from_script,
  from_verification_key,
}
use cardano/assets
use cardano/transaction.{
  Datum, DatumHash, InlineDatum, NoDatum, Output, Transaction, placeholder,
}
use smart_wallet/withdrawal_scripts/recipient_datum_logic.{
  Anything, BytesOfLength, Constr, DataCheck, Equals, IntBetween, OneOf,
  check_valid, data_satisfies, params_valid, payout_datums_valid,
  payouts_match_rules,
}

const wallet_hash = #"22222222222222222222222222222222222222222222222222222222"

const vault = #"33333333333333333333333333333333333333333333333333333333"

const other_script = #"44444444444444444444444444444444444444444444444444444444"

const owner = #"55555555555555555555555555555555555555555555555555555555"

/// A recipient datum shaped like `VaultDatum { owner: ByteArray, unlock: Int }`.
type VaultDatum {
  owner: ByteArray,
  unlock: Int,
}

fn vault_check() -> DataCheck {
  Constr { index: 0, fields: [BytesOfLength(28), IntBetween(0, 1_000)] }
}

fn rules() -> Pairs<Credential, DataCheck> {
  [Pair(Script(vault), vault_check())]
}

fn output(address: Address, datum: Datum) -> Output {
  Output {
    address,
    value: assets.from_lovelace(2_000_000),
    datum,
    reference_script: None,
  }
}

fn wallet_continuation() -> Output {
  output(from_script(wallet_hash), NoDatum)
}

fn tx_paying(address: Address, datum: Datum) -> Transaction {
  Transaction {
    ..placeholder,
    outputs: [wallet_continuation(), output(address, datum)],
  }
}

fn to_vault(datum: Data) -> Transaction {
  tx_paying(from_script(vault), InlineDatum(datum))
}

fn good_vault_datum() -> Data {
  let datum: Data = VaultDatum { owner, unlock: 500 }
  datum
}

// ------------------------------------------------------------ data_satisfies

test anything_accepts_any_value() {
  data_satisfies(good_vault_datum(), Anything) && data_satisfies(
    "bytes",
    Anything,
  )
}

test equals_accepts_exact_value() {
  data_satisfies(good_vault_datum(), Equals(good_vault_datum()))
}

test equals_rejects_other_value() {
  let other: Data = VaultDatum { owner, unlock: 501 }
  !data_satisfies(other, Equals(good_vault_datum()))
}

test one_of_accepts_listed_value() {
  let a: Data = 1
  let b: Data = 2
  data_satisfies(b, OneOf([a, b]))
}

test one_of_rejects_unlisted_value() {
  let a: Data = 1
  let b: Data = 2
  let c: Data = 3
  !data_satisfies(c, OneOf([a, b]))
}

test constr_accepts_matching_shape() {
  data_satisfies(good_vault_datum(), vault_check())
}

test constr_rejects_wrong_index() {
  let check = Constr { index: 1, fields: [Anything, Anything] }
  !data_satisfies(good_vault_datum(), check)
}

test constr_rejects_missing_field() {
  let check = Constr { index: 0, fields: [Anything] }
  !data_satisfies(good_vault_datum(), check)
}

test constr_rejects_extra_field() {
  let check = Constr { index: 0, fields: [Anything, Anything, Anything] }
  !data_satisfies(good_vault_datum(), check)
}

test constr_rejects_field_out_of_range() {
  let datum: Data = VaultDatum { owner, unlock: 1_001 }
  !data_satisfies(datum, vault_check())
}

test constr_rejects_short_owner() {
  let datum: Data = VaultDatum { owner: #"00", unlock: 1 }
  !data_satisfies(datum, vault_check())
}

test constr_halts_on_non_constructor() fail {
  let datum: Data = 42
  data_satisfies(datum, vault_check())
}

test int_between_halts_on_bytes() fail {
  let datum: Data = #"00"
  data_satisfies(datum, IntBetween(0, 10))
}

// --------------------------------------------------------------- params_valid

test params_accept_distinct_credentials() {
  params_valid(
    Script(wallet_hash),
    [Pair(Script(vault), Anything), Pair(Script(other_script), Anything)],
  )
}

test params_accept_empty_rules() {
  params_valid(Script(wallet_hash), [])
}

test params_reject_duplicate_credential() {
  !params_valid(
    Script(wallet_hash),
    [Pair(Script(vault), Anything), Pair(Script(vault), Equals(0))],
  )
}

test params_reject_rule_on_wallet() {
  !params_valid(Script(wallet_hash), [Pair(Script(wallet_hash), Anything)])
}

// -------------------------------------------------------- payouts_match_rules

test rules_accept_well_formed_vault_payout() {
  payouts_match_rules(
    to_vault(good_vault_datum()),
    Script(wallet_hash),
    rules(),
  )
}

test rules_reject_malformed_vault_payout() {
  let datum: Data = VaultDatum { owner, unlock: 5_000 }
  !payouts_match_rules(to_vault(datum), Script(wallet_hash), rules())
}

test rules_reject_vault_payout_without_datum() {
  !payouts_match_rules(
    tx_paying(from_script(vault), NoDatum),
    Script(wallet_hash),
    rules(),
  )
}

test rules_reject_vault_payout_with_datum_hash() {
  !payouts_match_rules(
    tx_paying(from_script(vault), DatumHash(#"00")),
    Script(wallet_hash),
    rules(),
  )
}

test rules_ignore_unlisted_script() {
  payouts_match_rules(
    tx_paying(from_script(other_script), NoDatum),
    Script(wallet_hash),
    rules(),
  )
}

test rules_ignore_key_payout() {
  payouts_match_rules(
    tx_paying(from_verification_key(owner), NoDatum),
    Script(wallet_hash),
    rules(),
  )
}

test rules_exempt_wallet_outputs() {
  let tx = Transaction { ..placeholder, outputs: [wallet_continuation()] }
  payouts_match_rules(
    tx,
    Script(wallet_hash),
    [Pair(Script(wallet_hash), Equals(0))],
  )
}

test rules_check_every_listed_payout() {
  let bad: Data = VaultDatum { owner, unlock: 5_000 }
  let tx = Transaction {
    ..placeholder,
    outputs: [
      wallet_continuation(),
      output(from_script(vault), InlineDatum(good_vault_datum())),
      output(from_script(vault), InlineDatum(bad)),
    ],
  }
  !payouts_match_rules(tx, Script(wallet_hash), rules())
}

test rules_match_on_payment_credential_whatever_the_stake() {
  let address = Address {
    payment_credential: Script(vault),
    stake_credential: Some(Inline(VerificationKey(owner))),
  }
  let datum: Data = VaultDatum { owner, unlock: 5_000 }
  !payouts_match_rules(
    tx_paying(address, InlineDatum(datum)),
    Script(wallet_hash),
    rules(),
  )
}

// -------------------------------------------------------- payout_datums_valid

/// The hook form: a typed `expect` plus a field check, as a consumer's own
/// delegated script would write it.
fn typed_vault_check(address: Address, datum: Datum) -> Bool {
  if address.payment_credential == Script(vault) {
    expect InlineDatum(raw) = datum
    expect VaultDatum { owner: o, .. }: VaultDatum = raw
    o == owner
  } else {
    True
  }
}

test hook_accepts_typed_datum() {
  payout_datums_valid(
    to_vault(good_vault_datum()),
    Script(wallet_hash),
    typed_vault_check,
  )
}

test hook_rejects_wrong_owner() {
  let datum: Data = VaultDatum { owner: vault, unlock: 1 }
  !payout_datums_valid(to_vault(datum), Script(wallet_hash), typed_vault_check)
}

test hook_halts_on_untyped_datum() fail {
  let datum: Data = 42
  payout_datums_valid(to_vault(datum), Script(wallet_hash), typed_vault_check)
}

// ---------------------------------------------------------------- properties

/// An `IntBetween` check holds exactly inside its bounds; the generator spans
/// both sides of each bound.
test prop_int_between_iff_in_range(n via fuzz.int_between(-100, 1_100)) {
  let inside = 0 <= n && n <= 1_000
  fuzz.label(
    if inside {
      @"in range"
    } else {
      @"out of range"
    },
  )
  let datum: Data = VaultDatum { owner, unlock: n }
  data_satisfies(datum, vault_check()) == inside
}

// ------------------------------------------------------------------ pitfalls

/// A datum nested inside a datum: `Outer { inner: VaultDatum, tag: Int }`.
type Outer {
  inner: VaultDatum,
  tag: Int,
}

/// Constructor `index` with one integer field. Indices past 6 leave the compact
/// CBOR tags (121..127 cover indices 0..6) and use a different encoding.
fn constr_int(index: Int, field: Int) -> Data {
  builtin.constr_data(index, [builtin.i_data(field)])
}

test nested_constr_checks_inner_fields() {
  let check = Constr { index: 0, fields: [vault_check(), Equals(1)] }
  let good: Data = Outer { inner: VaultDatum { owner, unlock: 10 }, tag: 1 }
  let bad_inner: Data = Outer {
    inner: VaultDatum { owner, unlock: 10_000 },
    tag: 1,
  }
  let bad_tag: Data = Outer { inner: VaultDatum { owner, unlock: 10 }, tag: 2 }
  and {
    data_satisfies(good, check),
    !data_satisfies(bad_inner, check),
    !data_satisfies(bad_tag, check),
  }
}

test constr_index_beyond_compact_tags() {
  let datum = constr_int(7, 3)
  and {
    data_satisfies(datum, Constr { index: 7, fields: [IntBetween(0, 5)] }),
    !data_satisfies(datum, Constr { index: 6, fields: [IntBetween(0, 5)] }),
  }
}

/// A unit-like constructor has no fields: `fields: []` matches it, and a
/// constructor with fields does not match `fields: []`.
test constr_without_fields() {
  let c3 = builtin.constr_data(3, [])
  let c7 = constr_int(7, 0)
  and {
    data_satisfies(c3, Constr { index: 3, fields: [] }),
    !data_satisfies(c7, Constr { index: 7, fields: [] }),
  }
}

test int_between_bounds_are_inclusive() {
  let lo: Data = -5
  let hi: Data = 5
  let below: Data = -6
  let above: Data = 6
  and {
    data_satisfies(lo, IntBetween(-5, 5)),
    data_satisfies(hi, IntBetween(-5, 5)),
    !data_satisfies(below, IntBetween(-5, 5)),
    !data_satisfies(above, IntBetween(-5, 5)),
  }
}

/// Integers beyond 64 bits are compared exactly, not truncated.
test int_between_handles_big_integers() {
  let big: Data = 18_446_744_073_709_551_616
  and {
    !data_satisfies(big, IntBetween(0, 18_446_744_073_709_551_615)),
    data_satisfies(big, IntBetween(0, 18_446_744_073_709_551_616)),
  }
}

test bytes_of_length_zero_matches_empty_bytes() {
  let empty: Data = #""
  let one: Data = #"00"
  and {
    data_satisfies(empty, BytesOfLength(0)),
    !data_satisfies(one, BytesOfLength(0)),
  }
}

test bytes_of_length_halts_on_constructor() fail {
  data_satisfies(good_vault_datum(), BytesOfLength(28))
}

/// `OneOf` compares by equality, so a value of another kind is simply not
/// listed (no halt).
test one_of_rejects_value_of_other_kind() {
  let a: Data = 1
  let bytes: Data = #"01"
  !data_satisfies(bytes, OneOf([a]))
}

/// `Equals` is structural: same fields under another constructor index is a
/// different value.
test equals_distinguishes_constructor_index() {
  let c7 = constr_int(7, 0)
  let other: Data = builtin.constr_data(8, [builtin.i_data(0)])
  !data_satisfies(other, Equals(c7))
}

// ------------------------------------------------- params: unsatisfiable rules

test check_valid_accepts_satisfiable_checks() {
  let zero: Data = 0
  list.all(
    [
      Anything,
      Equals(0),
      OneOf([zero]),
      Constr { index: 0, fields: [] },
      IntBetween(3, 3),
      BytesOfLength(0),
      vault_check(),
    ],
    check_valid,
  )
}

test check_valid_rejects_empty_one_of() {
  !check_valid(OneOf([]))
}

test check_valid_rejects_inverted_range() {
  !check_valid(IntBetween(10, 9))
}

test check_valid_rejects_negative_index() {
  !check_valid(Constr { index: -1, fields: [] })
}

test check_valid_rejects_negative_length() {
  !check_valid(BytesOfLength(-1))
}

test check_valid_rejects_nested_unsatisfiable_field() {
  !check_valid(
    Constr {
      index: 0,
      fields: [Anything, Constr { index: 0, fields: [IntBetween(1, 0)] }],
    },
  )
}

test params_reject_unsatisfiable_rule() {
  !params_valid(Script(wallet_hash), [Pair(Script(vault), IntBetween(1, 0))])
}

// ---------------------------------------------- payouts: placement pitfalls

/// A payout is checked even when other inputs fund it: the script cannot tell
/// whose lovelace an output carries, so it is conservative.
test rules_check_payouts_funded_by_other_inputs() {
  let bad: Data = VaultDatum { owner, unlock: 10_000 }
  let tx = Transaction {
    ..placeholder,
    outputs: [output(from_script(vault), InlineDatum(bad))],
  }
  !payouts_match_rules(tx, Script(wallet_hash), rules())
}

/// An output at the wallet's payment credential is exempt whatever its stake
/// credential; the core wallet already forbids stray outputs there.
test rules_exempt_wallet_credential_with_other_stake() {
  let address = Address {
    payment_credential: Script(wallet_hash),
    stake_credential: Some(Inline(VerificationKey(owner))),
  }
  let tx = Transaction { ..placeholder, outputs: [output(address, NoDatum)] }
  payouts_match_rules(tx, Script(wallet_hash), rules())
}

/// A rule keyed by a script hash does not match a key credential with the same
/// bytes.
test rules_distinguish_key_and_script_credentials() {
  payouts_match_rules(
    tx_paying(from_verification_key(vault), NoDatum),
    Script(wallet_hash),
    rules(),
  )
}

/// A rule may target a key credential too, e.g. to force a datum carrying a
/// payment reference.
test rules_apply_to_key_credentials() {
  let key_rules = [Pair(VerificationKey(owner), Equals(7))]
  let seven: Data = 7
  let eight: Data = 8
  and {
    payouts_match_rules(
      tx_paying(from_verification_key(owner), InlineDatum(seven)),
      Script(wallet_hash),
      key_rules,
    ),
    !payouts_match_rules(
      tx_paying(from_verification_key(owner), InlineDatum(eight)),
      Script(wallet_hash),
      key_rules,
    ),
  }
}

/// With several rules, each payout is checked against its own credential's
/// rule only.
test rules_select_by_credential() {
  let multi = [
    Pair(Script(vault), vault_check()),
    Pair(Script(other_script), Equals(1)),
  ]
  let one: Data = 1
  let ok = Transaction {
    ..placeholder,
    outputs: [
      output(from_script(vault), InlineDatum(good_vault_datum())),
      output(from_script(other_script), InlineDatum(one)),
    ],
  }
  // The vault datum is valid for `vault` but not for `other_script`.
  let misrouted = Transaction {
    ..placeholder,
    outputs: [
      output(from_script(vault), InlineDatum(good_vault_datum())),
      output(from_script(other_script), InlineDatum(good_vault_datum())),
    ],
  }
  payouts_match_rules(ok, Script(wallet_hash), multi) && !payouts_match_rules(
    misrouted,
    Script(wallet_hash),
    multi,
  )
}

/// The other direction halts: `1` is no constructor, so the vault's `Constr`
/// rule cannot even read it.
test rules_reject_other_scripts_datum_at_vault() fail {
  let multi = [
    Pair(Script(vault), vault_check()),
    Pair(Script(other_script), Equals(1)),
  ]
  let one: Data = 1
  payouts_match_rules(
    tx_paying(from_script(vault), InlineDatum(one)),
    Script(wallet_hash),
    multi,
  )
}

/// A datum of the wrong kind halts the check, which rejects the transaction.
test rules_reject_wrong_kind_datum() fail {
  let bytes: Data = #"deadbeef"
  payouts_match_rules(to_vault(bytes), Script(wallet_hash), rules())
}

test rules_accept_no_outputs() {
  payouts_match_rules(placeholder, Script(wallet_hash), rules())
}

// -------------------------------------------------------- encoding fixture

/// One rule set exercising every `DataCheck` variant. Its CBOR is pinned here
/// and in the MeshJS tests (`withdrawal_scripts.test.ts`), so the off-chain
/// encoder cannot drift from the on-chain type.
fn fixture_rules() -> Pairs<Credential, DataCheck> {
  let one: Data = 1
  let ab: Data = #"ab"
  let unit_constr: Data = builtin.constr_data(2, [])
  [
    Pair(
      Script(vault),
      Constr {
        index: 0,
        fields: [
          BytesOfLength(28),
          IntBetween(-1, 1_000),
          OneOf([one, ab]),
          Equals(unit_constr),
          Anything,
        ],
      },
    ),
    Pair(VerificationKey(owner), Constr { index: 7, fields: [] }),
  ]
}

test fixture_rules_cbor() {
  let data: Data = fixture_rules()
  builtin.serialise_data(data) == #"a2d87a9f581c33333333333333333333333333333333333333333333333333333333ffd87c9f009fd87e9f181cffd87d9f201903e8ffd87b9f9f0141abffffd87a9fd87b80ffd87980ffffd8799f581c55555555555555555555555555555555555555555555555555555555ffd87c9f0780ff"
}

// ---------------------------------------------------------- more properties

/// `OneOf` holds exactly for listed values.
test prop_one_of_iff_listed(n via fuzz.int_between(0, 9)) {
  let listed = n == 2 || n == 5
  fuzz.label(
    if listed {
      @"listed"
    } else {
      @"unlisted"
    },
  )
  let a: Data = 2
  let b: Data = 5
  let value: Data = n
  data_satisfies(value, OneOf([a, b])) == listed
}

/// A `Constr` check with `k` field checks matches a one-field datum exactly
/// when `k == 1`.
test prop_constr_arity_must_match(k via fuzz.int_between(0, 3)) {
  fuzz.label(
    if k == 1 {
      @"matching arity"
    } else {
      @"wrong arity"
    },
  )
  let datum = constr_int(7, 0)
  let fields = list.repeat(Anything, k)
  data_satisfies(datum, Constr { index: 7, fields }) == ( k == 1 )
}
