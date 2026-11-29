//// Reference vote validator: dispatches the mint/spend redeemers to
//// `dao/vote/{mint,spend}`. See `docs/dao/spec.md` §3.d.

use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use contracts_library/dao/types.{
  BurnVotes, Cancel, MintVote, TallyVote, VoteDatum, VoteRedeemer,
  VoteTokenRedeemer,
}
use contracts_library/dao/utils.{get_dao_settings}
use contracts_library/dao/vote/mint.{validate_burn_votes, validate_mint_vote}
use contracts_library/dao/vote/spend.{validate_vote_cancel, validate_vote_tally}

/// Vote artifact script: its hash is the vote NFT policy id and the address
/// where vote artifacts live while awaiting tally.
validator vote(
  staked_token_policy: PolicyId,
  staked_token_name: AssetName,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) {
  mint(redeemer: VoteTokenRedeemer, own_policy: PolicyId, self: Transaction) {
    when redeemer is {
      MintVote { out_idx } -> {
        let settings = get_dao_settings(
          self,
          settings_policy,
          settings_token_name,
        )
        validate_mint_vote(
          settings.stake_validator,
          staked_token_policy,
          staked_token_name,
          settings.proposal_validator,
          own_policy,
          out_idx,
          self,
        )
      }
      BurnVotes -> validate_burn_votes(own_policy, self)
    }
  }

  spend(
    datum: Option<VoteDatum>,
    redeemer: VoteRedeemer,
    own_ref: OutputReference,
    self: Transaction,
  ) {
    expect Some(vote_datum) = datum
    when redeemer is {
      TallyVote { out_idx } -> {
        let settings = get_dao_settings(
          self,
          settings_policy,
          settings_token_name,
        )
        validate_vote_tally(
          settings.proposal_validator,
          vote_datum,
          out_idx,
          own_ref,
          self,
        )
      }
      Cancel -> validate_vote_cancel(vote_datum, own_ref, self)
    }
  }

  else(_) {
    fail
  }
}
