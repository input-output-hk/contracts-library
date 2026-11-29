//// Smart wallet — the withdraw-0 script framework.
////
//// These helpers let a delegated withdraw-0 script read its own configuration
//// or mutable state (stored in the wallet datum's `spenders` or `depositors`
//// map, keyed by the script's own hash) and decide whether it is being
//// removed. They are used by delegated scripts' `publish` and `withdraw`
//// handlers, never by the core wallet.
////
//// A delegated script is trusted to be well-formed: the core validates neither
//// the size nor the semantics of its `Data`. It should validate its initial
//// `Data` in `publish`, verify its own input→output transition in `withdraw`
//// when stateful, keep its `Data` small (it is copied into every wallet UTxO),
//// rely on its own entry only, and accept `UnregisterCredential` when leaving
//// (or when the same transaction re-registers it) — a script that refuses to
//// unregister blocks `Close` and removal.

use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{ScriptHash}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName, has_nft}
use cardano/certificate.{Certificate, RegisterCredential, UnregisterCredential}
use cardano/transaction.{InlineDatum, Output, Transaction}
use smart_wallet/checks
use smart_wallet/types.{WalletDatum}

/// The `Data` the NFT-bearing wallet output datum associates with `own_hash` in
/// the `spenders` map, i.e. a spender script's own initial (or current) mutable
/// state. Used by a spender script's `publish` handler to read and validate
/// its initial `Data` from the wallet UTxO.
pub fn own_withdrawal_data(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
) -> Data {
  own_data_from(
    self.outputs,
    wallet,
    wallet_token_name,
    own_hash,
    fn(datum) { datum.spenders },
  )
}

/// Like [`own_withdrawal_data`](#own_withdrawal_data) but reads the NFT-bearing
/// wallet *input* datum (the wallet UTxO being spent), i.e. a spender script's
/// own *current* mutable state before this transaction. Used by a stateful spender
/// script's `withdraw` handler to read the state it is transitioning from.
pub fn own_withdrawal_data_in(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
) -> Data {
  own_data_from(
    input_outputs(self),
    wallet,
    wallet_token_name,
    own_hash,
    fn(datum) { datum.spenders },
  )
}

/// Whether `own_hash` is being *removed* from the `spenders` map in this
/// transaction: it is listed in the NFT-bearing wallet input datum but not in
/// its NFT-bearing output datum (or there is no NFT-bearing output at all, as on
/// `Close`). Used by a
/// spender script's `publish` handler to accept unregistration only when the
/// script is actually leaving a wallet, so it cannot be unregistered out of
/// band.
pub fn own_withdrawal_removed(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
) -> Bool {
  own_removed(
    self,
    wallet,
    wallet_token_name,
    own_hash,
    fn(datum) { datum.spenders },
  )
}

/// The canonical `Data` marker stored by stateless delegated scripts (`0`).
pub fn stateless_data_valid(data: Data) -> Bool {
  let canonical: Data = 0
  data == canonical
}

/// Whether a stateless spender script's own `Data` is still the canonical
/// marker on both the wallet input and output, i.e. no one rewrote it on a
/// spend.
pub fn own_withdrawal_stateless_unchanged(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
) -> Bool {
  stateless_data_valid(
    own_withdrawal_data_in(self, wallet, wallet_token_name, own_hash),
  ) && stateless_data_valid(
    own_withdrawal_data(self, wallet, wallet_token_name, own_hash),
  )
}

/// Whether a stateless deposit script's own `Data` is still the canonical
/// marker on both the wallet input and output, i.e. no one rewrote it on a
/// deposit.
pub fn own_depositor_stateless_unchanged(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
) -> Bool {
  stateless_data_valid(
    own_depositor_data_in(self, wallet, wallet_token_name, own_hash),
  ) && stateless_data_valid(
    own_depositor_data(self, wallet, wallet_token_name, own_hash),
  )
}

/// The `Data` the NFT-bearing wallet output datum associates with `own_hash` in
/// the `depositors` map, i.e. a deposit script's own configuration. Used by a
/// deposit script's `publish` handler to read and validate its initial `Data`
/// from the wallet UTxO.
pub fn own_depositor_data(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
) -> Data {
  own_data_from(
    self.outputs,
    wallet,
    wallet_token_name,
    own_hash,
    fn(datum) { datum.depositors },
  )
}

/// Like [`own_depositor_data`](#own_depositor_data) but reads the NFT-bearing
/// wallet *input* datum (the wallet UTxO being spent), i.e. a deposit script's
/// own current configuration before this transaction. Used by a deposit script's
/// `withdraw` handler to read the configuration it validates against.
pub fn own_depositor_data_in(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
) -> Data {
  own_data_from(
    input_outputs(self),
    wallet,
    wallet_token_name,
    own_hash,
    fn(datum) { datum.depositors },
  )
}

/// Whether `own_hash` is being *removed* from the `depositors` map in this
/// transaction: it is listed in the NFT-bearing wallet input datum but not in
/// its NFT-bearing output datum (or there is no NFT-bearing output at all, as on
/// `Close`). Used by a
/// deposit script's `publish` handler to accept unregistration only when the
/// script is actually leaving a wallet, so it cannot be unregistered out of
/// band.
pub fn own_depositor_removed(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
) -> Bool {
  own_removed(
    self,
    wallet,
    wallet_token_name,
    own_hash,
    fn(datum) { datum.depositors },
  )
}

/// The `Data` the wallet's output datum associates with `own_hash` in the map
/// selected by `select`.
fn own_data_from(
  outputs: List<Output>,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
  select: fn(WalletDatum) -> Pairs<ScriptHash, Data>,
) -> Data {
  expect Some(datum) = wallet_datum(outputs, wallet, wallet_token_name)
  expect Some(data) = pairs.get_first(select(datum), own_hash)
  data
}

/// Whether `own_hash` is being removed from the map selected by `select`.
fn own_removed(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
  select: fn(WalletDatum) -> Pairs<ScriptHash, Data>,
) -> Bool {
  expect Some(input_datum) = wallet_datum(
    input_outputs(self),
    wallet,
    wallet_token_name,
  )
  let in_input = pairs.has_key(select(input_datum), own_hash)
  let in_output = when
    wallet_datum(self.outputs, wallet, wallet_token_name)
  is {
    Some(output_datum) -> pairs.has_key(select(output_datum), own_hash)
    None -> False
  }
  in_input && !in_output
}

/// The outputs of the transaction's inputs.
fn input_outputs(self: Transaction) -> List<Output> {
  list.map(self.inputs, fn(input) { input.output })
}

/// The NFT-bearing wallet UTxO's datum at `wallet`, if present among `outputs`.
fn wallet_datum(
  outputs: List<Output>,
  wallet: Credential,
  wallet_token_name: AssetName,
) -> Option<WalletDatum> {
  expect Script(wallet_hash) = wallet
  when
    list.find(
      outputs,
      fn(output) {
        output.address.payment_credential == wallet && has_nft(
          output.value,
          wallet_hash,
          wallet_token_name,
        )
      },
    )
  is {
    Some(output) -> {
      expect InlineDatum(raw) = output.datum
      expect datum: WalletDatum = raw
      Some(datum)
    }
    None -> None
  }
}

// ------------------------------------------------------- reference scripts

/// Which wallet-UTxO map a reference script keeps its own `Data` in: the
/// `spenders` map (spend scripts) or the `depositors` map (deposit scripts).
pub type ReferenceRole {
  Spender
  Depositor
}

fn role_data(
  role: ReferenceRole,
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
) -> Data {
  when role is {
    Spender -> own_withdrawal_data(self, wallet, wallet_token_name, own_hash)
    Depositor -> own_depositor_data(self, wallet, wallet_token_name, own_hash)
  }
}

fn role_removed(
  role: ReferenceRole,
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
) -> Bool {
  when role is {
    Spender -> own_withdrawal_removed(self, wallet, wallet_token_name, own_hash)
    Depositor ->
      own_depositor_removed(self, wallet, wallet_token_name, own_hash)
  }
}

fn role_stateless_unchanged(
  role: ReferenceRole,
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
) -> Bool {
  when role is {
    Spender ->
      own_withdrawal_stateless_unchanged(
        self,
        wallet,
        wallet_token_name,
        own_hash,
      )
    Depositor ->
      own_depositor_stateless_unchanged(
        self,
        wallet,
        wallet_token_name,
        own_hash,
      )
  }
}

/// The shared `publish` handler of the reference spender/depositor scripts.
/// On `RegisterCredential` the script's own `Data` is validated by
/// `register_check`. On `UnregisterCredential`, removal is accepted when the
/// script is leaving the wallet, or when the same transaction re-registers it
/// (re-adding a hash still listed in the other map, whose credential is still
/// registered). Either way a wallet input must be present (`role_removed`
/// requires it), so the script cannot be unregistered out of band, and it can
/// never end the transaction unregistered while still listed.
pub fn reference_publish(
  certificate: Certificate,
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  role: ReferenceRole,
  register_check: fn(Data) -> Bool,
) -> Bool {
  when certificate is {
    RegisterCredential { credential: Script(own_hash), .. } ->
      register_check(role_data(role, self, wallet, wallet_token_name, own_hash))
    UnregisterCredential { credential: Script(own_hash), .. } ->
      role_removed(role, self, wallet, wallet_token_name, own_hash) || checks.script_reregistered(
        own_hash,
        self,
      )
    _ -> fail
  }
}

/// The shared `withdraw` guard of stateless reference scripts: the script's
/// canonical own `Data` must be unchanged on both wallet legs, and the spend
/// must satisfy the script's particular `rule`.
pub fn reference_withdraw(
  self: Transaction,
  wallet: Credential,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
  role: ReferenceRole,
  rule: fn(Transaction) -> Bool,
) -> Bool {
  role_stateless_unchanged(role, self, wallet, wallet_token_name, own_hash) && rule(
    self,
  )
}
