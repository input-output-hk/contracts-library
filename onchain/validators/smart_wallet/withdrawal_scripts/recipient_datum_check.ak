//// Reference validator for the delegated `recipient_datum_check` withdrawal
//// script: payouts to the listed script (or key) payment credentials must
//// carry an inline datum satisfying that credential's `DataCheck`, so a spend
//// cannot strand funds at a script under a datum it will never accept.
//// Stateless (`Data = 0`). Consumers may use it as-is, or embed
//// `payout_datums_valid` with their own predicate (e.g. a typed `expect`) in
//// their own validators. See
//// `contracts_library/smart_wallet/withdrawal_scripts/recipient_datum_logic.ak`.

use cardano/address.{Credential, Script}
use cardano/assets.{AssetName}
use cardano/certificate.{Certificate}
use cardano/transaction.{Transaction}
use contracts_library/smart_wallet/withdrawal
use contracts_library/smart_wallet/withdrawal_scripts/recipient_datum_logic.{
  DataCheck, params_valid, payouts_match_rules,
}

/// Delegated recipient-datum script (withdraw-0). Registration requires a
/// usable rule set and the canonical `Data`; every spend's payouts to a listed
/// payment credential must carry an inline datum meeting its rule. The rules
/// are a parameter, so changing them is one `UpdatePermissions` swapping the
/// old instance for the new one.
validator recipient_datum_check(
  wallet: Credential,
  wallet_token_name: AssetName,
  rules: Pairs<Credential, DataCheck>,
) {
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    withdrawal.reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      withdrawal.Spender,
      fn(d) {
        params_valid(wallet, rules) && withdrawal.stateless_data_valid(d)
      },
    )
  }

  withdraw(_redeemer: Data, account: Credential, self: Transaction) {
    expect Script(own_hash) = account
    withdrawal.reference_withdraw(
      self,
      wallet,
      wallet_token_name,
      own_hash,
      withdrawal.Spender,
      fn(t) { payouts_match_rules(t, wallet, rules) },
    )
  }

  else(_) {
    fail
  }
}
