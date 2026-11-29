//// Reference validator for a stateful `spending_window` withdrawal script:
//// limits the wallet to at most one spend per `window` milliseconds. See
//// `contracts_library/smart_wallet/withdrawal_scripts/spending_window_logic.ak` for the state
//// type and logic.

use cardano/address.{Credential, Script}
use cardano/assets.{AssetName}
use cardano/certificate.{Certificate}
use cardano/transaction.{Transaction}
use contracts_library/smart_wallet/withdrawal
use contracts_library/smart_wallet/withdrawal_scripts/spending_window_logic.{
  initial_state_valid, validate_withdraw,
}

validator spending_window(
  wallet: Credential,
  wallet_token_name: AssetName,
  window: Int,
) {
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    withdrawal.reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      withdrawal.Spender,
      initial_state_valid,
    )
  }

  withdraw(_redeemer: Data, account: Credential, self: Transaction) {
    expect Script(own_hash) = account
    validate_withdraw(self, wallet, wallet_token_name, own_hash, window)
  }

  else(_) {
    fail
  }
}
