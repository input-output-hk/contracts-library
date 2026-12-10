/**
 * Datum/redeemer encoding for the DAO contracts.
 *
 * CBOR constructor layout matching the Aiken blueprint in onchain/plutus.json:
 *   StakePositionDatum  = Constr 0 [owner: Credential, delegatee: Option<Credential>, locks: [Lock]]
 *   StakeRedeemer       = Deposit=0 | DelegateTo{delegatee}=1 | Withdraw{amount}=2
 *                       | ClosePosition=3 | CreateProposal=4 | CosignProposal{proposal_id}=5
 *                       | VoteProposal{proposal_id, voted_option}=6
 *   StakeTokenRedeemer = CreatePosition{owner_utxo, out_idx}=0 | CloseStakePosition=1
 *   ProposalThresholds  = Constr 0 [create, cosign, accept, vote, execute]
 *   ProposalTimingConfig= Constr 0 [draft_length, voting_length, tally_length]
 *   ProposalStatus      = Draft{cosigning_stake}=0 | Voting=1 | Tally{votes: [Int]}=2
 *   ProposalDatum       = Constr 0 [thresholds, timing_config, start_time, status, results: [ScriptHash]]
 *   DaoSettings         = Constr 0 [thresholds, timings, stake, proposal, vote validator]
 *   ProposalTokenRedeemer = MintProposal{results, out_idx}=0 | BurnProposal=1
 *   ProposalRedeemer    = Cosign=0 | AcceptDraft=1 | RejectDraft=2 | EndVotingStage=3
 *                       | TallyVotes=4 | EndProposal{winner: Option<ScriptHash>}=5
 *   VoteDatum           = Constr 0 [stake_owner: Credential, proposal, voted_option, stake]
 *   VoteRedeemer        = TallyVote{out_idx}=0 | Cancel=1
 *   VoteTokenRedeemer   = MintVote{out_idx}=0 | BurnVotes=1
 */

import {
  type Asset,
  type Data,
  mConStr,
  mConStr0,
  mConStr1,
  mConStr2,
  type PlutusScript,
  resolveScriptHash,
  type TxInput,
} from "@meshsdk/core";

import { credentialToData, option } from "../common.js";
import { outputRefToData } from "../settings/datum.js";
import type {
  DaoSettings,
  PollEffectParams,
  ProposalDatum,
  ProposalParams,
  ProposalRedeemer,
  ProposalStatus,
  ProposalThresholds,
  ProposalTimingConfig,
  ProposalTokenRedeemer,
  StakeParams,
  StakePositionDatum,
  StakeRedeemer,
  StakeTokenRedeemer,
  VoteDatum,
  VoteParams,
  VoteRedeemer,
  VoteTokenRedeemer,
} from "./types.js";

/** Minimum ada the DAO's artifact UTxOs (proposal, vote) carry. */
export const DEFAULT_MIN_UTXO_LOVELACE = 2_000_000n;

/** The value of a UTxO: the ada minimum plus the script's own NFT. */
export function nftValue(script: PlutusScript, tokenName: string): Asset[] {
  return [
    { unit: "lovelace", quantity: DEFAULT_MIN_UTXO_LOVELACE.toString() },
    {
      unit: resolveScriptHash(script.code, script.version) + tokenName,
      quantity: "1",
    },
  ];
}

// ------------------------------------------------------------ stake datum

export function stakePositionDatumToData(d: StakePositionDatum): Data {
  return mConStr0([
    credentialToData(d.owner),
    option(d.delegatee, (c) => credentialToData(c)),
    // A record (unlike the old tuple) encodes as Constr 0 + fields
    d.locks.map((l) => mConStr0([l.proposalId, l.unlockTime, l.stake])),
  ]);
}

// ------------------------------------------------------------ stake redeemers

export function stakeRedeemerToData(r: StakeRedeemer): Data {
  switch (r.kind) {
    case "Deposit":
      return mConStr0([]);
    case "DelegateTo":
      return mConStr1([option(r.delegatee, (c) => credentialToData(c))]);
    case "Withdraw":
      return mConStr2([r.amount]);
    case "ClosePosition":
      return mConStr(3, []);
    case "CreateProposal":
      return mConStr(4, []);
    case "CosignProposal":
      return mConStr(5, [r.proposalId]);
    case "VoteProposal":
      return mConStr(6, [r.proposalId, r.votedOption]);
  }
}

export function createPositionRedeemer(
  ownerUtxo: TxInput,
  outIdx: number,
): Data {
  return mConStr0([outputRefToData(ownerUtxo), outIdx]);
}

export function closeStakePositionRedeemer(): Data {
  return mConStr1([]);
}

export function stakeTokenRedeemerToData(r: StakeTokenRedeemer): Data {
  return r.kind === "CreatePosition"
    ? createPositionRedeemer(r.ownerUtxo, r.outIdx)
    : closeStakePositionRedeemer();
}

// ------------------------------------------------------------ proposal datum

export function proposalThresholdsToData(t: ProposalThresholds): Data {
  return mConStr0([t.create, t.cosign, t.accept, t.vote, t.execute]);
}

export function proposalTimingConfigToData(t: ProposalTimingConfig): Data {
  return mConStr0([t.draftLength, t.votingLength, t.tallyLength]);
}

export function proposalStatusToData(s: ProposalStatus): Data {
  switch (s.kind) {
    case "Draft":
      return mConStr0([s.cosigningStake]);
    case "Voting":
      return mConStr1([]);
    case "Tally":
      return mConStr2([s.votes]);
  }
}

export function proposalDatumToData(d: ProposalDatum): Data {
  return mConStr0([
    proposalThresholdsToData(d.thresholds),
    proposalTimingConfigToData(d.timingConfig),
    d.startTime,
    proposalStatusToData(d.status),
    d.results,
  ]);
}

export function daoSettingsToData(s: DaoSettings): Data {
  return mConStr0([
    proposalThresholdsToData(s.thresholds),
    proposalTimingConfigToData(s.timings),
    s.stakeValidator,
    s.proposalValidator,
    s.voteValidator,
  ]);
}

// ------------------------------------------------------------ proposal redeemers

export function proposalTokenRedeemerToData(r: ProposalTokenRedeemer): Data {
  return r.kind === "MintProposal"
    ? mintProposalRedeemer(r.results, r.outIdx)
    : mConStr1([]);
}

export function mintProposalRedeemer(results: string[], outIdx: number): Data {
  return mConStr0([results, outIdx]);
}

export function burnProposalRedeemer(): Data {
  return mConStr1([]);
}

export function proposalRedeemerToData(r: ProposalRedeemer): Data {
  switch (r.kind) {
    case "Cosign":
      return mConStr0([]);
    case "AcceptDraft":
      return mConStr1([]);
    case "RejectDraft":
      return mConStr2([]);
    case "EndVotingStage":
      return mConStr(3, []);
    case "TallyVotes":
      return mConStr(4, []);
    case "EndProposal":
      return mConStr(5, [option(r.winner, (w) => w)]);
  }
}

export function cosignRedeemer(): Data {
  return proposalRedeemerToData({ kind: "Cosign" });
}

export function acceptDraftRedeemer(): Data {
  return proposalRedeemerToData({ kind: "AcceptDraft" });
}

export function rejectDraftRedeemer(): Data {
  return proposalRedeemerToData({ kind: "RejectDraft" });
}

export function endVotingStageRedeemer(): Data {
  return proposalRedeemerToData({ kind: "EndVotingStage" });
}

export function tallyVotesRedeemer(): Data {
  return proposalRedeemerToData({ kind: "TallyVotes" });
}

export function endProposalRedeemer(winner: string | null): Data {
  return proposalRedeemerToData({ kind: "EndProposal", winner });
}

// ------------------------------------------------------------ vote datum

export function voteDatumToData(d: VoteDatum): Data {
  return mConStr0([
    credentialToData(d.stakeOwner),
    d.proposal,
    d.votedOption,
    d.stake,
  ]);
}

/**
 * Redeemer `TallyVote { out_idx }`: `outIdx` points at the output where this
 * vote's lovelace refund must go (tagged with the vote's own output reference
 * as inline datum — see `dao/vote/spend.ak`).
 */
export function tallyVoteRedeemer(outIdx: number): Data {
  return mConStr0([outIdx]);
}

export function cancelVoteRedeemer(): Data {
  return mConStr1([]);
}

export function voteRedeemerToData(r: VoteRedeemer): Data {
  return r.kind === "TallyVote"
    ? tallyVoteRedeemer(r.outIdx)
    : cancelVoteRedeemer();
}

export function voteTokenRedeemerToData(r: VoteTokenRedeemer): Data {
  return r.kind === "MintVote" ? mintVoteRedeemer(r.outIdx) : mConStr1([]);
}

export function mintVoteRedeemer(outIdx: number): Data {
  return mConStr0([outIdx]);
}

export function burnVotesRedeemer(): Data {
  return mConStr1([]);
}

// ------------------------------------------------------------ validator params

export function proposalParamsToData(p: ProposalParams): Data[] {
  return [
    p.stakeTokenPolicy,
    p.stakeTokenName,
    p.settingsPolicy,
    p.settingsTokenName,
  ];
}

export function stakeParamsToData(p: StakeParams): Data[] {
  return [
    p.stakeTokenPolicy,
    p.stakeTokenName,
    p.settingsPolicy,
    p.settingsTokenName,
  ];
}

export function voteParamsToData(p: VoteParams): Data[] {
  return [
    p.stakeTokenPolicy,
    p.stakeTokenName,
    p.settingsPolicy,
    p.settingsTokenName,
  ];
}

// --------------------------------------------------------- poll-effect candidate

export function pollEffectParamsToData(p: PollEffectParams): Data[] {
  return [p.proposalPolicy];
}

/**
 * Redeemer of the poll-effect candidate's withdraw-0 execution. The protocol
 * never inspects it (the reference candidate re-checks the closure with
 * `am_i_the_winner` instead), so any well-formed Data works — this is the unit.
 */
export function pollEffectWithdrawalRedeemer(): Data {
  return mConStr0([]);
}
