//// Smart wallet — reusable check functions.

use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use authorization
use cardano/address.{Address, Credential, Script}
use cardano/assets.{AssetName, Assets, Lovelace, PolicyId}
use cardano/certificate.{
  Certificate, RegisterAndDelegateCredential, RegisterCredential,
  UnregisterCredential,
}
use cardano/transaction.{
  InlineDatum, Output, OutputReference, Publish, Transaction, find_input,
}
use smart_wallet/types.{WalletDatum}
use smart_wallet/utils

/// Base M-of-N floor: reads the wallet config (members + threshold) from the
/// settings UTxO and asserts at least `threshold` of `members` signed. The
/// spending validator stays agnostic of how members and threshold are sourced.
pub fn signed_m_of_n(
  self: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> Bool {
  let config = utils.get_wallet_config(
    self,
    settings_policy,
    settings_token_name,
  )
  members_signed(config.members, config.threshold, self.extra_signatories)
}

/// Pure M-of-N predicate: at least `threshold` of `members` appear in
/// `extra_signatories`.
///
/// `members` is treated as a set: a duplicate member counts once, and the
/// threshold must satisfy `0 < threshold <= distinct member count`. Signatures
/// from non-members are ignored, and a member counts at most once even if it
/// appears twice in `extra_signatories`.
pub fn members_signed(
  members: List<VerificationKeyHash>,
  threshold: Int,
  extra_signatories: List<VerificationKeyHash>,
) -> Bool {
  let unique_members = list.unique(members)
  let valid_threshold = threshold > 0 && threshold <= list.length(
    unique_members,
  )
  let signed = list.count(
    unique_members,
    fn(member) { list.has(extra_signatories, member) },
  )
  valid_threshold && signed >= threshold
}

/// Whether every key in a delegated-script map is unique. `same_keys` and
/// `withdrawals_equal` rely on key uniqueness to compare maps as sets.
pub fn keys_unique(scripts: Pairs<ScriptHash, Data>) -> Bool {
  let keys = pairs.keys(scripts)
  list.length(keys) == list.length(list.unique(keys))
}

/// Delegation check: every script in `required` keys a reward withdrawal in
/// `withdrawals`, i.e. each delegated withdraw-0 script ran and approved. The
/// spend and deposit paths assert this conjunction so no configured
/// authorization can be omitted.
pub fn withdrawals_invoked(
  required: Pairs<ScriptHash, Data>,
  withdrawals: Pairs<Credential, Lovelace>,
) -> Bool {
  list.all(
    pairs.keys(required),
    fn(script_hash) { pairs.has_key(withdrawals, Script(script_hash)) },
  )
}

/// Publication check: every script in `scripts` was published in this
/// transaction. That requires both a `RegisterCredential` certificate for its
/// stake credential and the matching `Publish` redeemer (the CIP-69 script
/// witness), so the script's `publish` handler actually ran and validated its
/// initial `Data`. A bare certificate — notably a legacy registration that needs
/// no witness — is not enough.
pub fn withdrawals_published(
  scripts: Pairs<ScriptHash, Data>,
  self: Transaction,
) -> Bool {
  list.all(scripts, fn(pair) { published_in_tx(pair.1st, self) })
}

/// Update check: every script *added* by `new` (a hash absent from `old`) was
/// published in this transaction, i.e. registered **and** witnessed by its
/// matching `Publish` redeemer. Scripts present in `old` are assumed already
/// published and are skipped here.
pub fn withdrawals_added_published(
  old: Pairs<ScriptHash, Data>,
  new: Pairs<ScriptHash, Data>,
  self: Transaction,
) -> Bool {
  list.all(
    new,
    fn(pair) {
      if pairs.has_key(old, pair.1st) {
        True
      } else {
        published_in_tx(pair.1st, self)
      }
    },
  )
}

/// Update check: every script *removed* by `new` (a hash in `old` but not in
/// `new`) was unregistered via an `UnregisterCredential` certificate, freeing
/// its stake credential so it may be registered (and re-validated) again later.
pub fn withdrawals_removed_unregistered(
  old: Pairs<ScriptHash, Data>,
  new: Pairs<ScriptHash, Data>,
  self: Transaction,
) -> Bool {
  list.all(
    old,
    fn(pair) {
      if pairs.has_key(new, pair.1st) {
        True
      } else {
        list.any(
          self.certificates,
          fn(certificate) {
            when certificate is {
              UnregisterCredential { credential: Script(h), .. } ->
                h == pair.1st
              _ -> False
            }
          },
        )
      }
    },
  )
}

/// Registration check: every script in `scripts` is still registered once the
/// transaction's certificates are applied, i.e. the last certificate touching
/// its stake credential (if any) is a registration, not an
/// `UnregisterCredential`. Scripts left registered can still be invoked as
/// withdrawals; an unregistered one would make every `Spend` or `Deposit` that
/// requires it fail at the ledger. An unregister followed by a re-register ends
/// registered and is allowed.
///
/// Optional safeguard. It guards against mistakes, not a malicious admin (who
/// can already `Close` the wallet). You may leave it out when your off-chain
/// tooling guarantees the certificate set, saving roughly 270 bytes of script
/// size on every transaction that uses the wallet script.
pub fn withdrawals_stay_registered(
  scripts: Pairs<ScriptHash, Data>,
  self: Transaction,
) -> Bool {
  no_dangling_unregistration(
    self.certificates,
    fn(hash) { pairs.has_key(scripts, hash) },
  )
}

/// Whether this transaction re-registers `hash`: it registers its stake
/// credential and leaves it registered once all certificates are applied (the
/// single-script form of
/// [`withdrawals_stay_registered`](#withdrawals_stay_registered), plus an
/// explicit registration). Used by the reference `publish` handlers to accept
/// an unregistration that the same transaction undoes — re-adding a hash that
/// is still listed in the other map.
pub fn script_reregistered(hash: ScriptHash, self: Transaction) -> Bool {
  list.any(self.certificates, fn(c) { registers(c, hash) }) && no_dangling_unregistration(
    self.certificates,
    fn(h) { h == hash },
  )
}

/// A single pass over the certificates: every `UnregisterCredential` of a
/// script for which `listed` holds must be followed by a re-registration of
/// it. A later
/// unregistration is checked in turn when the pass reaches it, so the last
/// certificate touching each listed script is a registration. Certificates for
/// unlisted credentials, or other kinds, only cost the walk itself.
fn no_dangling_unregistration(
  certificates: List<Certificate>,
  listed: fn(ScriptHash) -> Bool,
) -> Bool {
  when certificates is {
    [] -> True
    [certificate, ..rest] -> {
      let ok = when certificate is {
        UnregisterCredential { credential: Script(hash), .. } ->
          !listed(hash) || list.any(rest, fn(later) { registers(later, hash) })
        _ -> True
      }
      ok && no_dangling_unregistration(rest, listed)
    }
  }
}

/// Whether `certificate` registers the stake credential of `hash`.
fn registers(certificate: Certificate, hash: ScriptHash) -> Bool {
  when certificate is {
    RegisterCredential { credential: Script(h), .. } -> h == hash
    RegisterAndDelegateCredential { credential: Script(h), .. } -> h == hash
    _ -> False
  }
}

/// Update check: every script *kept* across the update (a hash in both `old`
/// and `new`) carries identical `Data`. Changing a script's data therefore
/// requires removing (unregistering) and re-adding (re-publishing) it.
pub fn withdrawals_kept_unchanged(
  old: Pairs<ScriptHash, Data>,
  new: Pairs<ScriptHash, Data>,
) -> Bool {
  list.all(
    new,
    fn(pair) {
      when pairs.get_first(old, pair.1st) is {
        Some(old_data) -> old_data == pair.2nd
        None -> True
      }
    },
  )
}

/// A single script was published in this transaction: its stake credential was
/// registered via a `RegisterCredential` certificate **and** the transaction
/// carries a matching `Publish` redeemer at that certificate's index. The
/// redeemer is the CIP-69 script witness, so its presence proves the script's
/// `publish` handler ran; a legacy registration certificate has no such
/// redeemer.
fn published_in_tx(hash: ScriptHash, self: Transaction) -> Bool {
  list.any(
    self.redeemers,
    fn(redeemer) {
      when redeemer.1st is {
        Publish { at, certificate } ->
          when certificate is {
            RegisterCredential { credential: Script(h), .. } ->
              h == hash && when list.at(self.certificates, at) is {
                Some(RegisterCredential { credential: Script(cert_hash), .. }) ->
                  cert_hash == hash
                _ -> False
              }
            _ -> False
          }
        _ -> False
      }
    },
  )
}

/// Spend check: the wallet survives the spend at the same address with its
/// permission set intact, without gaining value and with no attached reference
/// script. `depositors` is immutable across a spend (only `UpdatePermissions`
/// may change the map), the `spenders` key set is fixed (only
/// `UpdatePermissions` may add or remove delegated scripts), and the
/// continuation's value is a subset of the input's — a spend only removes value;
/// additions belong to `Deposit`. The transaction must recreate the wallet: an
/// NFT-bearing output at the wallet's address carrying an inline `WalletDatum`
/// meeting those conditions. Any other output at the wallet's payment credential
/// is rejected: without the NFT it could never be spent and would permanently
/// lock funds. Spender `Data` may change: each spender script enforces its own
/// transition.
pub fn validate_spend_continuation(
  old_datum: WalletDatum,
  old_value: Assets,
  old_address: Address,
  wallet_policy: PolicyId,
  wallet_token_name: AssetName,
  self: Transaction,
) -> Bool {
  let wallet_outputs = list.filter(
    self.outputs,
    fn(output) { output.address.payment_credential == Script(wallet_policy) },
  )
  let continuations = list.filter(
    wallet_outputs,
    fn(output) {
      assets.has_nft(output.value, wallet_policy, wallet_token_name)
    },
  )
  !list.is_empty(continuations) && list.length(wallet_outputs) == list.length(
    continuations,
  ) && list.all(
    continuations,
    fn(output) {
      expect InlineDatum(raw) = output.datum
      expect new_datum: WalletDatum = raw
      and {
        output.address == old_address,
        output.reference_script == None,
        keys_unique(new_datum.spenders),
        keys_unique(new_datum.depositors),
        withdrawals_equal(old_datum.depositors, new_datum.depositors),
        same_keys(old_datum.spenders, new_datum.spenders),
        value_contains(old_value, output.value),
      }
    },
  )
}

/// Close check: the wallet's `admin` authorizes, and the wallet NFT (under the
/// spending script's own policy, read from the wallet UTxO at `own_ref`) is
/// burned in this transaction. Closing spends the wallet UTxO and destroys its
/// identifying NFT, releasing whatever funds remain, and unregisters every
/// delegated script (`spenders` and `depositors`) so their stake deposits are
/// refunded.
pub fn validate_close(
  admin: Credential,
  own_ref: OutputReference,
  self: Transaction,
) -> Bool {
  let Transaction { inputs, mint, .. } = self
  expect Some(own_input) = find_input(inputs, own_ref)
  expect Script(own_hash) = own_input.output.address.payment_credential

  let burned = {
    expect [Pair(_, quantity)] = mint
      |> assets.tokens(own_hash)
      |> dict.to_pairs()
    quantity == -1
  }

  expect InlineDatum(raw) = own_input.output.datum
  expect datum: WalletDatum = raw

  and {
    authorization.is_authorized(admin, self.extra_signatories, self.withdrawals),
    burned,
    withdrawals_removed_unregistered(datum.spenders, [], self),
    withdrawals_removed_unregistered(datum.depositors, [], self),
  }
}

/// Deposit check: every script in the wallet's `depositors` map is invoked as a
/// reward withdrawal and approves, and the continuation at `out_ix` sits at the
/// same address with at least as much value (any asset, including lovelace and
/// the wallet NFT). A deposit preserves `spenders` and the `depositors` key set
/// (both are `UpdatePermissions`-only), while depositor `Data` may advance —
/// each deposit script enforces its own transition. A deposit can only add
/// funds, never spend them or change the permission set. With an empty
/// `depositors` map, a deposit needs no approval. Any other output at the
/// wallet's payment credential is rejected: without the NFT it could never be
/// spent and would permanently lock funds.
pub fn validate_deposit(
  out_ix: Int,
  own_ref: OutputReference,
  wallet_token_name: AssetName,
  self: Transaction,
) -> Bool {
  expect Some(own_input) = find_input(self.inputs, own_ref)
  expect InlineDatum(raw) = own_input.output.datum
  expect datum: WalletDatum = raw

  expect Some(continuation) = list.at(self.outputs, out_ix)
  expect InlineDatum(cont_raw) = continuation.datum
  expect cont_datum: WalletDatum = cont_raw

  let wallet_credential = own_input.output.address.payment_credential
  expect Script(wallet_policy) = wallet_credential
  let wallet_outputs = list.filter(
    self.outputs,
    fn(output) { output.address.payment_credential == wallet_credential },
  )
  let continuations = list.filter(
    wallet_outputs,
    fn(output) {
      assets.has_nft(output.value, wallet_policy, wallet_token_name)
    },
  )
  and {
    withdrawals_invoked(datum.depositors, self.withdrawals),
    continuation.address == own_input.output.address,
    continuation.reference_script == None,
    !list.is_empty(continuations) && list.length(wallet_outputs) == list.length(
      continuations,
    ),
    keys_unique(cont_datum.spenders),
    keys_unique(cont_datum.depositors),
    withdrawals_equal(datum.spenders, cont_datum.spenders),
    same_keys(datum.depositors, cont_datum.depositors),
    value_contains(continuation.value, own_input.output.value),
  }
}

/// Two script maps have the same keys with the same `Data`.
fn withdrawals_equal(
  old: Pairs<ScriptHash, Data>,
  new: Pairs<ScriptHash, Data>,
) -> Bool {
  let old_keys = list.unique(pairs.keys(old))
  let new_keys = list.unique(pairs.keys(new))
  list.length(old_keys) == list.length(new_keys) && list.all(
    old_keys,
    fn(hash) {
      when pairs.get_first(old, hash) is {
        Some(old_data) ->
          when pairs.get_first(new, hash) is {
            Some(new_data) -> old_data == new_data
            None -> False
          }
        None -> False
      }
    },
  )
}

/// Two script maps have the same key set, regardless of order. Keys are unique,
/// so equal length plus containment is set equality.
fn same_keys(old: Pairs<ScriptHash, Data>, new: Pairs<ScriptHash, Data>) -> Bool {
  let old_keys = list.unique(pairs.keys(old))
  let new_keys = list.unique(pairs.keys(new))
  list.length(old_keys) == list.length(new_keys) && list.all(
    old_keys,
    fn(hash) { list.has(new_keys, hash) },
  )
}

/// `superset` holds at least as much of every asset (and lovelace) as `subset`.
/// Used both ways: a deposit's continuation must contain the input (`superset` =
/// continuation), and a spend's continuation must be contained by the input
/// (`subset` = continuation).
fn value_contains(superset: Assets, subset: Assets) -> Bool {
  list.all(
    assets.flatten(subset),
    fn(triple) {
      let (policy, asset, qty) = triple
      assets.quantity_of(superset, policy, asset) >= qty
    },
  )
}

/// Aggregate value across `outputs` that sit at `credential` and carry the
/// wallet's NFT. NFT-less outputs at the wallet address are not wallet funds.
pub fn sum_at_credential(
  outputs: List<Output>,
  credential: Credential,
  wallet_token_name: AssetName,
) -> Assets {
  expect Script(wallet_hash) = credential
  list.foldl(
    outputs,
    assets.zero,
    fn(output, acc) {
      if output.address.payment_credential == credential && assets.has_nft(
        output.value,
        wallet_hash,
        wallet_token_name,
      ) {
        assets.merge(acc, output.value)
      } else {
        acc
      }
    },
  )
}
