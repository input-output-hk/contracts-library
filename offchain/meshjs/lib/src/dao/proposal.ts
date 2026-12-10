/**
 * Transaction parts for the DAO proposal validator (MeshJS).
 *
 * Action set:
 *   - `createProposalParts`  spend a stake position and mint the proposal NFT
 *   - `cosignProposalParts`  add cosigning stake during the draft phase
 *   - `acceptDraftParts`     advance Draft -> Voting
 *   - `rejectDraftParts`     burn a proposal that missed the cosign threshold
 *   - `endVotingStageParts`  advance Voting -> Tally
 *   - `tallyParts`           spend vote artifacts and burn vote NFTs
 *   - `endProposalParts`     burn the proposal NFT (execute or fail)
 *
 * Each returns the parts of the transaction; build them with a Mesh
 * `TxBuilder`, which selects the payer's inputs, collateral and change.
 */

import {
  applyParamsToScript,
  guard,
  mint,
  output,
  type PartEntry,
  type PlutusScript,
  referenceInput,
  resolveScriptHash,
  serializePlutusScript,
  spend,
  type UTxO,
  validity,
  withdrawal,
} from "@meshsdk/core";

import { nftNameFromRef, nftNameOf } from "../common.js";
import { outputRefToData } from "../settings/datum.js";
import {
  plutusVersion,
  proposalCompiledCode as proposalCode,
} from "./blueprint.js";
import {
  burnProposalRedeemer,
  burnVotesRedeemer,
  mintProposalRedeemer,
  nftValue,
  pollEffectWithdrawalRedeemer,
  proposalDatumToData,
  proposalParamsToData,
  proposalRedeemerToData,
  stakePositionDatumToData,
  stakeRedeemerToData,
  tallyVoteRedeemer,
} from "./datum.js";
import type {
  ProposalDatum,
  ProposalParams,
  ProposalRedeemer,
  StakePositionDatum,
} from "./types.js";

/** Phase end times (POSIX ms) derived from a proposal's immutable fields. */
function phaseBounds(datum: ProposalDatum) {
  const draftEnd = datum.startTime + datum.timingConfig.draftLength;
  const votingEnd = draftEnd + datum.timingConfig.votingLength;
  const tallyEnd = votingEnd + datum.timingConfig.tallyLength;
  return { draftEnd, votingEnd, tallyEnd };
}

/** The Plutus V3 script in the form MeshJS expects (parameterized). */
export function proposalScript(params: ProposalParams): PlutusScript {
  const code = applyParamsToScript(
    proposalCode,
    proposalParamsToData(params),
    "Mesh",
  );
  return { code, version: plutusVersion };
}

export function proposalScriptAddress(
  script: PlutusScript,
  networkId = 0,
): string {
  return serializePlutusScript(script, undefined, networkId).address;
}

/** Label of the proposal output, which the proposal mint redeemer points at. */
const PROPOSAL_OUTPUT = "proposal";

// ---------------------------------------------------- CreateProposal

export interface CreateProposalParams {
  /** The proposal validator script (its hash is the proposal NFT policy). */
  proposalScript: PlutusScript;
  /** The stake validator script used to spend the creating stake position. */
  stakeScript: PlutusScript;
  stakeUtxo: UTxO;
  stakeDatum: StakePositionDatum;
  settingsUtxo: UTxO;
  proposalDatum: ProposalDatum;
  /** POSIX ms the transaction is valid from. */
  validFrom: number;
  /**
   * POSIX ms the transaction is valid until, which becomes the proposal's
   * `startTime`: the validator requires the two to be equal (spec §5.f).
   * It must be the start of a slot, or the builder rounds the bound down and
   * the transaction is rejected; `slotStart(txBuilder, time)` gives one.
   */
  validUntil: number;
  /** Network id of the proposal address: 0 for test networks, 1 for mainnet. */
  networkId?: 0 | 1;
}

/**
 * Spend the creating stake position and mint the proposal NFT. The proposal's
 * `startTime` is `validUntil`, and the draft lock in the stake datum unlocks
 * `draft_length` after it; the values passed in the datums are overwritten
 * (spec §5.f).
 */
export function createProposalParts(p: CreateProposalParams): PartEntry[] {
  const proposalTokenName = nftNameFromRef(p.stakeUtxo.input);
  const proposalDatum: ProposalDatum = {
    ...p.proposalDatum,
    startTime: p.validUntil,
  };
  if (
    !p.stakeDatum.locks.some((lock) => lock.proposalId === proposalTokenName)
  ) {
    throw new Error(
      `stakeDatum must include the draft lock for the new proposal ${proposalTokenName}`,
    );
  }
  const stakeDatum: StakePositionDatum = {
    ...p.stakeDatum,
    locks: p.stakeDatum.locks.map((lock) =>
      lock.proposalId === proposalTokenName
        ? {
            ...lock,
            unlockTime: p.validUntil + proposalDatum.timingConfig.draftLength,
          }
        : lock,
    ),
  };

  return [
    stakeDatum.owner.kind === "key" &&
      guard.pubKey({ keyHash: stakeDatum.owner.hash }),
    mint.plutus({
      script: p.proposalScript,
      redeemer: {
        data: (tx) =>
          mintProposalRedeemer(
            proposalDatum.results,
            tx.output(PROPOSAL_OUTPUT),
          ),
      },
      assets: { [proposalTokenName]: 1n },
    }),
    spend.plutus({
      utxo: p.stakeUtxo,
      script: p.stakeScript,
      redeemer: { data: stakeRedeemerToData({ kind: "CreateProposal" }) },
    }),
    referenceInput({ utxo: p.settingsUtxo }),
    output({
      label: PROPOSAL_OUTPUT,
      address: proposalScriptAddress(p.proposalScript, p.networkId ?? 0),
      value: nftValue(p.proposalScript, proposalTokenName),
      datum: { type: "inline", data: proposalDatumToData(proposalDatum) },
    }),
    output({
      address: p.stakeUtxo.output.address,
      value: p.stakeUtxo.output.amount,
      datum: { type: "inline", data: stakePositionDatumToData(stakeDatum) },
    }),
    validity({ from: p.validFrom, until: p.validUntil }),
  ];
}

// ---------------------------------------------------- proposal spends

export interface ProposalSpendParams {
  script: PlutusScript;
  proposalUtxo: UTxO;
  /**
   * The settings UTxO, required only by actions that read governance
   * parameters (Cosign, TallyVotes); the rest resolve none on-chain.
   */
  settingsUtxo?: UTxO;
  /** The spent proposal's state (for phase-boundary derivation). */
  datum: ProposalDatum;
  /**
   * POSIX ms the transaction is valid from. Required by the actions that
   * check a phase has ended (RejectDraft, EndVotingStage, EndProposal).
   */
  validFrom?: number;
}

/** `p.validFrom`, or a clear error for an action that needs it. */
function requiredValidFrom(p: ProposalSpendParams, action: string): number {
  if (p.validFrom === undefined) {
    throw new Error(
      `${action} needs \`validFrom\`: it checks a phase has ended`,
    );
  }
  return p.validFrom;
}

/**
 * Spend a proposal UTxO with `redeemer` and reproduce it with
 * `continuationDatum` (or close it entirely, burning the NFT, when
 * `continuationDatum` is null).
 */
function proposalSpendParts(
  p: ProposalSpendParams,
  redeemer: ProposalRedeemer,
  continuationDatum: ProposalDatum | null,
): PartEntry[] {
  const policyId = resolveScriptHash(p.script.code, p.script.version);
  const tokenName = nftNameOf(p.proposalUtxo, policyId);
  return [
    spend.plutus({
      utxo: p.proposalUtxo,
      script: p.script,
      redeemer: { data: proposalRedeemerToData(redeemer) },
    }),
    p.settingsUtxo && referenceInput({ utxo: p.settingsUtxo }),
    continuationDatum
      ? output({
          address: p.proposalUtxo.output.address,
          value: nftValue(p.script, tokenName),
          datum: {
            type: "inline",
            data: proposalDatumToData(continuationDatum),
          },
        })
      : mint.plutus({
          script: p.script,
          redeemer: { data: burnProposalRedeemer() },
          assets: { [tokenName]: -1n },
        }),
  ];
}

// ---------------------------------------------------- Cosign

export interface CosignProposalParams extends ProposalSpendParams {
  /** Cosigning reads the settings (stake validator hash) on-chain. */
  settingsUtxo: UTxO;
  /** The stake validator script used to spend the cosigning stake position. */
  stakeScript: PlutusScript;
  stakeUtxo: UTxO;
  stakeDatum: StakePositionDatum;
  /** The continuing proposal datum (status/co-signing stake updated). */
  proposalDatum: ProposalDatum;
}

/** Cosign a draft. Valid until the draft window closes (see proposal/spend.ak). */
export function cosignProposalParts(p: CosignProposalParams): PartEntry[] {
  const policyId = resolveScriptHash(p.script.code, p.script.version);
  const tokenName = nftNameOf(p.proposalUtxo, policyId);
  const authorizer = p.stakeDatum.delegatee ?? p.stakeDatum.owner;
  return [
    authorizer.kind === "key" && guard.pubKey({ keyHash: authorizer.hash }),
    proposalSpendParts(p, { kind: "Cosign" }, p.proposalDatum),
    spend.plutus({
      utxo: p.stakeUtxo,
      script: p.stakeScript,
      redeemer: {
        data: stakeRedeemerToData({
          kind: "CosignProposal",
          proposalId: tokenName,
        }),
      },
    }),
    output({
      address: p.stakeUtxo.output.address,
      value: p.stakeUtxo.output.amount,
      datum: { type: "inline", data: stakePositionDatumToData(p.stakeDatum) },
    }),
    validity({ until: phaseBounds(p.datum).draftEnd }),
  ];
}

// ---------------------------------------------------- simple transitions

export interface SimpleProposalParams extends ProposalSpendParams {
  continuationDatum: ProposalDatum;
}

/**
 * The winning effect's withdraw-0 execution, required by `EndProposal` when a
 * strict winner above the `execute` threshold exists. Its script hash is the
 * winner declared in the `EndProposal { winner }` redeemer, checked against
 * the tally by the proposal validator; the candidate's `am_i_the_winner` in
 * turn verifies that the closure named it.
 */
export interface WinnerEffect {
  script: PlutusScript;
}

export interface EndProposalParams extends ProposalSpendParams {
  /** Required when the poll has a winner above the execute threshold. */
  winnerEffect?: WinnerEffect;
}

/** Advance Draft -> Voting; valid until the draft window closes. */
export function acceptDraftParts(p: SimpleProposalParams): PartEntry[] {
  return [
    proposalSpendParts(p, { kind: "AcceptDraft" }, p.continuationDatum),
    validity({ until: phaseBounds(p.datum).draftEnd }),
  ];
}

export function rejectDraftParts(p: ProposalSpendParams): PartEntry[] {
  return [
    proposalSpendParts(p, { kind: "RejectDraft" }, null),
    validity({ from: requiredValidFrom(p, "RejectDraft") }),
  ];
}

export function endVotingStageParts(p: SimpleProposalParams): PartEntry[] {
  return [
    proposalSpendParts(p, { kind: "EndVotingStage" }, p.continuationDatum),
    validity({ from: requiredValidFrom(p, "EndVotingStage") }),
  ];
}

/**
 * Close the proposal. The winning effect, if any, runs as a withdraw-0
 * alongside it; the `EndProposal { winner }` redeemer declares its hash. The
 * effect's own redeemer is its private interface and is ignored by the
 * reference candidate.
 */
export function endProposalParts(p: EndProposalParams): PartEntry[] {
  const winner = p.winnerEffect
    ? resolveScriptHash(
        p.winnerEffect.script.code,
        p.winnerEffect.script.version,
      )
    : null;
  return [
    proposalSpendParts(p, { kind: "EndProposal", winner }, null),
    p.winnerEffect &&
      withdrawal.plutus({
        script: p.winnerEffect.script,
        redeemer: { data: pollEffectWithdrawalRedeemer() },
        amount: 0n,
      }),
    validity({ from: requiredValidFrom(p, "EndProposal") }),
  ];
}

// ---------------------------------------------------- Tally

export interface TallyParams extends ProposalSpendParams {
  /** Tallying reads the settings (vote validator hash) on-chain. */
  settingsUtxo: UTxO;
  continuationDatum: ProposalDatum;
  /** The vote validator script used to spend the vote artifacts. */
  voteScript: PlutusScript;
  /** Each vote artifact UTxO and the address to refund its ada to. */
  votes: Array<{ voteUtxo: UTxO; ownerAddress: string }>;
}

/**
 * Tally votes: spend each vote artifact, burn its vote NFT, and refund its
 * ada to the stake owner. Valid until the tally window closes.
 */
export function tallyParts(p: TallyParams): PartEntry[] {
  const votePolicy = resolveScriptHash(p.voteScript.code, p.voteScript.version);
  const burned: Record<string, bigint> = {};
  for (const { voteUtxo } of p.votes) {
    for (const a of voteUtxo.output.amount) {
      if (a.unit !== "lovelace" && a.unit.startsWith(votePolicy)) {
        burned[a.unit.slice(votePolicy.length)] = -1n;
      }
    }
  }

  return [
    /**
     * Per vote: spend with `TallyVote { out_idx }` pointing at the refund
     * output it declares — pure lovelace (>= the vote UTxO's), tagged with
     * the vote's own output reference as inline datum, addressed to the stake
     * owner (see `dao/vote/spend.ak`).
     */
    p.votes.map(({ voteUtxo, ownerAddress }, i) => [
      spend.plutus({
        utxo: voteUtxo,
        script: p.voteScript,
        redeemer: { data: (tx) => tallyVoteRedeemer(tx.output(`refund-${i}`)) },
      }),
      output({
        label: `refund-${i}`,
        address: ownerAddress,
        value: voteUtxo.output.amount.filter(
          (a) => a.unit === "lovelace" || !a.unit.startsWith(votePolicy),
        ),
        datum: { type: "inline", data: outputRefToData(voteUtxo.input) },
      }),
    ]),
    Object.keys(burned).length > 0 &&
      mint.plutus({
        script: p.voteScript,
        redeemer: { data: burnVotesRedeemer() },
        assets: burned,
      }),
    proposalSpendParts(p, { kind: "TallyVotes" }, p.continuationDatum),
    validity({ until: phaseBounds(p.datum).tallyEnd }),
  ];
}
