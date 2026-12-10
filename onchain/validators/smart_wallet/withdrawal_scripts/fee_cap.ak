//// Reference validator for the delegated `fee_cap` withdrawal script: caps the
//// fee of every wallet spend at `max_fee` lovelace, so the wallet's ADA cannot
//// be burned through the fee. Stateless (`Data = 0`). Consumers may use it
//// as-is or embed `fee_within_cap` in their own validators. See
//// `contracts_library/smart_wallet/withdrawal_scripts/fee_cap_logic.ak` for why the cap is a
//// parameter and how to raise it.

use cardano/address.{Credential, Script}
use cardano/assets.{AssetName, Lovelace}
use cardano/certificate.{Certificate}
use cardano/transaction.{Transaction}
use contracts_library/smart_wallet/withdrawal
use contracts_library/smart_wallet/withdrawal_scripts/fee_cap_logic.{
  fee_within_cap, params_valid,
}

/// Delegated fee-cap script (withdraw-0). Registration requires a positive
/// cap and the canonical `Data`; every spend must pay a fee of at most
/// `max_fee` lovelace.
validator fee_cap(
  wallet: Credential,
  wallet_token_name: AssetName,
  max_fee: Lovelace,
) {
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    withdrawal.reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      withdrawal.Spender,
      fn(d) { params_valid(max_fee) && withdrawal.stateless_data_valid(d) },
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
      fn(t) { fee_within_cap(t, max_fee) },
    )
  }

  else(_) {
    fail
  }
}
