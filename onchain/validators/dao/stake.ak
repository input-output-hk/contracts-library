//// Reference stake validator: dispatches the mint/spend redeemers to
//// `dao/stake/{mint,spend}`. See `docs/dao/spec.md` §3.d.

use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use contracts_library/dao/stake/mint.{
  validate_close_position, validate_create_position,
}
use contracts_library/dao/stake/spend.{
  validate_stake_close_position, validate_stake_cosign,
  validate_stake_create_proposal, validate_stake_delegate,
  validate_stake_deposit, validate_stake_vote, validate_stake_withdraw,
}
use contracts_library/dao/types.{
  ClosePosition, CloseStakePosition, CosignProposal, CreatePosition,
  CreateProposal, DelegateTo, Deposit, StakePositionDatum, StakeRedeemer,
  StakeTokenRedeemer, VoteProposal, Withdraw,
}
use contracts_library/dao/utils.{get_dao_settings}

/// Stake position script: its hash is the stake NFT policy id and the address
/// where positions live. Governance parameters and sibling script hashes are
/// read at runtime from the settings UTxO located by its NFT.
validator stake(
  staked_token_policy: PolicyId,
  staked_token_name: AssetName,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) {
  mint(redeemer: StakeTokenRedeemer, own_policy: PolicyId, self: Transaction) {
    when redeemer is {
      CreatePosition { owner_utxo, out_idx } ->
        validate_create_position(
          staked_token_policy,
          staked_token_name,
          owner_utxo,
          own_policy,
          out_idx,
          self,
        )
      CloseStakePosition -> validate_close_position(own_policy, self)
    }
  }

  spend(
    datum: Option<StakePositionDatum>,
    redeemer: StakeRedeemer,
    own_ref: OutputReference,
    self: Transaction,
  ) {
    expect Some(stake_datum) = datum
    when redeemer is {
      Deposit ->
        validate_stake_deposit(
          staked_token_policy,
          staked_token_name,
          stake_datum,
          own_ref,
          self,
        )
      DelegateTo { delegatee } ->
        validate_stake_delegate(
          staked_token_policy,
          staked_token_name,
          stake_datum,
          delegatee,
          own_ref,
          self,
        )
      Withdraw { amount } ->
        validate_stake_withdraw(
          staked_token_policy,
          staked_token_name,
          stake_datum,
          amount,
          own_ref,
          self,
        )
      ClosePosition ->
        validate_stake_close_position(
          staked_token_policy,
          staked_token_name,
          stake_datum,
          own_ref,
          self,
        )
      CreateProposal -> {
        let settings = get_dao_settings(
          self,
          settings_policy,
          settings_token_name,
        )
        validate_stake_create_proposal(
          settings,
          staked_token_policy,
          staked_token_name,
          stake_datum,
          own_ref,
          self,
        )
      }
      CosignProposal { proposal_id } -> {
        let settings = get_dao_settings(
          self,
          settings_policy,
          settings_token_name,
        )
        validate_stake_cosign(
          settings,
          staked_token_policy,
          staked_token_name,
          stake_datum,
          proposal_id,
          own_ref,
          self,
        )
      }
      VoteProposal { proposal_id, voted_option: _ } -> {
        let settings = get_dao_settings(
          self,
          settings_policy,
          settings_token_name,
        )
        validate_stake_vote(
          settings,
          staked_token_policy,
          staked_token_name,
          stake_datum,
          proposal_id,
          own_ref,
          self,
        )
      }
    }
  }

  else(_) {
    fail
  }
}
