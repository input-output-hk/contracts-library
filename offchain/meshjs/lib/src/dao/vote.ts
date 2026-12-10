/**
 * Transaction parts for the DAO vote validator (MeshJS).
 *
 * Action set:
 *   - `voteParts`  spend a stake position and mint a vote NFT locked to a choice
 *
 * The vote NFT is later burned during tally (see `tallyParts` in proposal.ts).
 */

import {
  applyParamsToScript,
  guard,
  mint,
  output,
  type PartEntry,
  type PlutusScript,
  referenceInput,
  serializePlutusScript,
  spend,
  type UTxO,
  validity,
} from "@meshsdk/core";

import { nftNameFromRef } from "../common.js";
import { plutusVersion, voteCompiledCode as voteCode } from "./blueprint.js";
import {
  mintVoteRedeemer,
  nftValue,
  stakePositionDatumToData,
  stakeRedeemerToData,
  voteDatumToData,
  voteParamsToData,
} from "./datum.js";
import type {
  ProposalDatum,
  StakePositionDatum,
  VoteDatum,
  VoteParams,
} from "./types.js";

/** The Plutus V3 script in the form MeshJS expects (parameterized). */
export function voteScript(params: VoteParams): PlutusScript {
  const code = applyParamsToScript(voteCode, voteParamsToData(params), "Mesh");
  return { code, version: plutusVersion };
}

export function voteScriptAddress(script: PlutusScript, networkId = 0): string {
  return serializePlutusScript(script, undefined, networkId).address;
}

/** Label of the vote output, which the vote mint redeemer points at. */
const VOTE_OUTPUT = "vote";

export interface VoteBuilderParams {
  /** The vote validator script (its hash is the vote NFT policy). */
  voteScript: PlutusScript;
  /** The stake validator script used to spend the voting stake position. */
  stakeScript: PlutusScript;
  stakeUtxo: UTxO;
  /** The stake position's continuation datum. */
  stakeDatum: StakePositionDatum;
  /** The proposal UTxO referenced for the proposal's state. */
  proposalUtxo: UTxO;
  /** The referenced proposal's datum (for the voting-phase unlock time). */
  proposalDatum: ProposalDatum;
  settingsUtxo: UTxO;
  voteDatum: VoteDatum;
  /** POSIX ms the transaction is valid from. */
  validFrom: number;
  /** Network id of the vote address: 0 for test networks, 1 for mainnet. */
  networkId?: 0 | 1;
}

/**
 * Spend a stake position and mint a vote NFT carrying `voteDatum`. The
 * transaction is valid until the proposal's voting phase ends.
 */
export function voteParts(p: VoteBuilderParams): PartEntry[] {
  const voteTokenName = nftNameFromRef(p.stakeUtxo.input);
  const { proposal: proposalId, votedOption } = p.voteDatum;
  const unlock =
    p.proposalDatum.startTime +
    p.proposalDatum.timingConfig.draftLength +
    p.proposalDatum.timingConfig.votingLength;
  const authorizer = p.stakeDatum.delegatee ?? p.stakeDatum.owner;

  return [
    authorizer.kind === "key" && guard.pubKey({ keyHash: authorizer.hash }),
    mint.plutus({
      script: p.voteScript,
      redeemer: { data: (tx) => mintVoteRedeemer(tx.output(VOTE_OUTPUT)) },
      assets: { [voteTokenName]: 1n },
    }),
    spend.plutus({
      utxo: p.stakeUtxo,
      script: p.stakeScript,
      redeemer: {
        data: stakeRedeemerToData({
          kind: "VoteProposal",
          proposalId,
          votedOption,
        }),
      },
    }),
    referenceInput({ utxo: p.proposalUtxo }),
    referenceInput({ utxo: p.settingsUtxo }),
    output({
      label: VOTE_OUTPUT,
      address: voteScriptAddress(p.voteScript, p.networkId ?? 0),
      value: nftValue(p.voteScript, voteTokenName),
      datum: { type: "inline", data: voteDatumToData(p.voteDatum) },
    }),
    output({
      address: p.stakeUtxo.output.address,
      value: p.stakeUtxo.output.amount,
      datum: { type: "inline", data: stakePositionDatumToData(p.stakeDatum) },
    }),
    validity({ from: p.validFrom, until: unlock }),
  ];
}
