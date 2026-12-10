//// Reference validator for the smart wallet (see `docs/smart-wallet/design.typ`).
//// Thin wrapper over the reusable predicates in `contracts_library/smart_wallet`: a
//// multivalidator — a one-shot minting policy that creates the wallet's
//// identifying NFT, plus the spending script with its base M-of-N floor.
//// Consumers may use this as-is or embed the `checks` functions in their own
//// validators.

use aiken/collection/list
use aiken/crypto.{ScriptHash}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{InlineDatum, OutputReference, Transaction, find_input}
use contracts_library/authorization
use contracts_library/smart_wallet/checks
use contracts_library/smart_wallet/mint.{validate_burn, validate_mint}
use contracts_library/smart_wallet/types.{
  Burn, Close, Deposit, Mint, MintRedeemer, Spend, SpendRedeemer,
  UpdatePermissions, WalletDatum,
}

/// Multivalidator for a smart wallet. A wallet UTxO is identified by the NFT
/// minted under this script's own policy (one-shot, via `seed_utxo`). Its datum
/// carries the delegated `spenders` and `depositors` maps; the `admin`
/// credential allowed to change them is a script parameter. `Spend` releases
/// funds when at least `threshold` of `members` (read from the wallet
/// configuration) sign **and** every delegated spender script in the datum is
/// invoked, and the wallet survives without gaining value, with its `depositors`
/// map unchanged. `UpdatePermissions` lets the `admin` rewrite the config in
/// place.
/// `Deposit` lets the wallet's `depositors` scripts validate added funds without
/// spending or changing config.
validator smart_wallet(
  seed_utxo: OutputReference,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  wallet_token_name: AssetName,
  admin: Credential,
) {
  spend(
    datum: Option<WalletDatum>,
    redeemer: SpendRedeemer,
    own_ref: OutputReference,
    self: Transaction,
  ) {
    expect Some(wallet_datum) = datum
    expect Some(own_input) = find_input(self.inputs, own_ref)
    expect Script(own_hash) = own_input.output.address.payment_credential
    expect assets.has_nft(own_input.output.value, own_hash, wallet_token_name)
    when redeemer is {
      Spend -> and {
          checks.signed_m_of_n(self, settings_policy, settings_token_name),
          checks.withdrawals_invoked(wallet_datum.spenders, self.withdrawals),
          checks.validate_spend_continuation(
            wallet_datum,
            own_input.output.value,
            own_input.output.address,
            own_hash,
            wallet_token_name,
            self,
          ),
        }

      UpdatePermissions { out_ix } ->
        validate_config_update(admin, out_ix, own_ref, wallet_token_name, self)
      Deposit { out_ix } ->
        checks.validate_deposit(out_ix, own_ref, wallet_token_name, self)
      Close -> checks.validate_close(admin, own_ref, self)
    }
  }

  mint(redeemer: MintRedeemer, own_policy: PolicyId, self: Transaction) {
    when redeemer is {
      Mint { out_ix } ->
        validate_mint(
          seed_utxo,
          out_ix,
          own_policy,
          wallet_token_name,
          admin,
          self,
        )
      Burn -> validate_burn(own_policy, self)
    }
  }

  else(_) {
    fail
  }
}

/// Authorized rewrite of a wallet UTxO's config (`spenders` and `depositors`):
/// the script's `admin` parameter must approve, and the continuation at `out_ix`
/// must sit at the same address. All non-ADA assets are preserved exactly; ADA
/// may only increase, an explicit top-up exception so the admin can cover a
/// larger datum/min-UTxO. Apart from that top-up, only the config may change, so
/// an update cannot remove funds or add other assets. Any other output at the
/// wallet's payment credential is rejected: without the NFT it could never be
/// spent and would permanently lock funds.
fn validate_config_update(
  admin: Credential,
  out_ix: Int,
  own_ref: OutputReference,
  wallet_token_name: AssetName,
  self: Transaction,
) -> Bool {
  expect
    authorization.is_authorized(admin, self.extra_signatories, self.withdrawals)
  expect Some(own_input) = find_input(self.inputs, own_ref)
  expect Some(continuation) = list.at(self.outputs, out_ix)
  expect InlineDatum(raw) = continuation.datum
  expect new_datum: WalletDatum = raw
  expect InlineDatum(old_raw) = own_input.output.datum
  expect old_datum: WalletDatum = old_raw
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
    continuation.address == own_input.output.address,
    continuation.reference_script == None,
    !list.is_empty(continuations) && list.length(wallet_outputs) == list.length(
      continuations,
    ),
    assets.match_assets(continuation.value, own_input.output.value),
    assets.lovelace_of(continuation.value) >= assets.lovelace_of(
      own_input.output.value,
    ),
    checks.keys_unique(new_datum.spenders),
    checks.keys_unique(new_datum.depositors),
    checks.withdrawals_added_published(
      old_datum.spenders,
      new_datum.spenders,
      self,
    ),
    checks.withdrawals_kept_unchanged(old_datum.spenders, new_datum.spenders),
    checks.withdrawals_added_published(
      old_datum.depositors,
      new_datum.depositors,
      self,
    ),
    checks.withdrawals_kept_unchanged(
      old_datum.depositors,
      new_datum.depositors,
    ),
    checks.withdrawals_removed_unregistered(
      all_scripts(old_datum),
      all_scripts(new_datum),
      self,
    ),
    checks.withdrawals_stay_registered(all_scripts(new_datum), self),
  }
}

/// Both delegated-script maps of a wallet datum, as one list. A hash present in
/// both maps appears twice.
fn all_scripts(datum: WalletDatum) -> Pairs<ScriptHash, Data> {
  list.concat(datum.spenders, datum.depositors)
}
