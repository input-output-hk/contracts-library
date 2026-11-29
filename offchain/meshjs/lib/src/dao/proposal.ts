/**
 * Transaction builders for the DAO proposal validator (MeshJS).
 *
 * Action set:
 *   - `buildCreateProposalTx`  spend a stake position and mint the proposal NFT
 *   - `buildCosignProposalTx`  add cosigning stake during the draft phase
 *   - `buildAcceptDraftTx`     advance Draft -> Voting
 *   - `buildRejectDraftTx`     burn a proposal that missed the cosign threshold
 *   - `buildEndVotingStageTx`  advance Voting -> Tally
 *   - `buildTallyTx`           spend vote artifacts and burn vote NFTs
 *   - `buildEndProposalTx`     burn the proposal NFT (execute or fail)
 */

import {
  applyParamsToScript,
  type MeshTxBuilder,
  type PlutusScript,
  resolveScriptHash,
  SLOT_CONFIG_NETWORK,
  type SlotConfig,
  serializePlutusScript,
  serializeRewardAddress,
  type UTxO,
} from "@meshsdk/core";

import {
  enclosingSlotBound,
  finalizeTx,
  type Network,
  networkIdOf,
  nftNameFromRef,
  nftNameOf,
  slotBound,
} from "../common.js";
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
import { stakeScriptAddress } from "./stake.js";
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

/**
 * The create transaction's bounded validity window, in slots past the
 * enclosing slot of `now` (spec §5.f): the proposal's `start_time` anchors to
 * the window's upper bound, which the ledger forces to cover the inclusion
 * slot.
 */
export const CREATE_WINDOW_SLOTS = 30;

/** Timing of a create-proposal transaction (see `createProposalTiming`). */
export interface CreateProposalTiming {
  sinceSlot: number;
  untilSlot: number;
  /** The validity upper bound, which the proposal's `startTime` must equal. */
  startTime: number;
}

/**
 * Timing of a create-proposal transaction submitted at `now`. The validator
 * pins `startTime` to the validity range's upper bound (spec §5.f), because a
 * transaction cannot land after it: the window is `validityWindowSlots` past
 * the slot enclosing `now`, and `invalidHereafter(untilSlot)` makes
 * `untilSlot`'s start time the exclusive upper bound the validator sees.
 */
export function createProposalTiming(p: {
  now: number;
  slotConfig: SlotConfig;
  /** Create window in slots past `now` (default `CREATE_WINDOW_SLOTS`). */
  validityWindowSlots?: number;
}): CreateProposalTiming {
  const { slot: sinceSlot } = enclosingSlotBound(p.now, p.slotConfig);
  const untilSlot = sinceSlot + (p.validityWindowSlots ?? CREATE_WINDOW_SLOTS);
  const startTime =
    p.slotConfig.zeroTime +
    (untilSlot - p.slotConfig.zeroSlot) * p.slotConfig.slotLength;
  return { sinceSlot, untilSlot, startTime };
}

/** Value of a proposal UTxO: ada + proposal NFT. */
// ---------------------------------------------------- CreateProposal

export interface CreateProposalParams {
  txBuilder: MeshTxBuilder;
  /** The proposal validator script (its hash is the proposal NFT policy). */
  proposalScript: PlutusScript;
  /** The stake validator script used to spend the creating stake position. */
  stakeScript: PlutusScript;
  stakeUtxo: UTxO;
  stakeDatum: StakePositionDatum;
  settingsUtxo: UTxO;
  proposalDatum: ProposalDatum;
  /** Wall-clock the validity window is derived from (POSIX ms). */
  now: number;
  utxos: UTxO[];
  changeAddress: string;
  collateralUtxo: UTxO;
  network?: Network;
  customSlotConfig?: SlotConfig;
  /** Create validity window in slots past `now` (default `CREATE_WINDOW_SLOTS`). */
  validityWindowSlots?: number;
}

/**
 * Spend the creating stake position and mint the proposal NFT. Sets a bounded
 * validity window and derives `startTime` (and the draft lock) from its upper
 * bound; the values passed in the datums are overwritten (spec §5.f).
 */
export async function buildCreateProposalTx(
  p: CreateProposalParams,
): Promise<string> {
  const network = p.network ?? "preprod";
  const networkId = networkIdOf(network);
  const slotConfig = p.customSlotConfig ?? SLOT_CONFIG_NETWORK[network];
  const proposalPolicy = resolveScriptHash(
    p.proposalScript.code,
    p.proposalScript.version,
  );
  const timing = createProposalTiming({
    now: p.now,
    slotConfig,
    validityWindowSlots: p.validityWindowSlots,
  });
  const proposalTokenName = nftNameFromRef(p.stakeUtxo.input);

  // The validator pins `startTime` to the validity upper bound and the draft
  // lock to `startTime + draft_length` (spec §5.f), so the builder overwrites
  // both fields in the submitted datums; use `createProposalTiming` to
  // predict them.
  const proposalDatum: ProposalDatum = {
    ...p.proposalDatum,
    startTime: timing.startTime,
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
            unlockTime:
              timing.startTime + proposalDatum.timingConfig.draftLength,
          }
        : lock,
    ),
  };

  if (stakeDatum.owner.kind === "key") {
    p.txBuilder.requiredSignerHash(stakeDatum.owner.hash);
  }

  p.txBuilder
    .mintPlutusScriptV3()
    .mint("1", proposalPolicy, proposalTokenName)
    .mintRedeemerValue(mintProposalRedeemer(proposalDatum.results, 0))
    .mintingScript(p.proposalScript.code)
    .spendingPlutusScriptV3()
    .txIn(
      p.stakeUtxo.input.txHash,
      p.stakeUtxo.input.outputIndex,
      p.stakeUtxo.output.amount,
      p.stakeUtxo.output.address,
    )
    .txInInlineDatumPresent()
    .txInRedeemerValue(stakeRedeemerToData({ kind: "CreateProposal" }))
    .txInScript(p.stakeScript.code)
    .readOnlyTxInReference(
      p.settingsUtxo.input.txHash,
      p.settingsUtxo.input.outputIndex,
    );

  p.txBuilder
    .txOut(
      proposalScriptAddress(p.proposalScript, networkId),
      nftValue(p.proposalScript, proposalTokenName),
    )
    .txOutInlineDatumValue(proposalDatumToData(proposalDatum))
    .txOut(
      stakeScriptAddress(p.stakeScript, networkId),
      p.stakeUtxo.output.amount,
    )
    .txOutInlineDatumValue(stakePositionDatumToData(stakeDatum));

  p.txBuilder
    .invalidBefore(timing.sinceSlot)
    .invalidHereafter(timing.untilSlot);
  return finalizeTx(p.txBuilder, {
    collateral: p.collateralUtxo,
    changeAddress: p.changeAddress,
    utxos: p.utxos,
  });
}

// ---------------------------------------------------- proposal spends

export interface ProposalSpendParams {
  txBuilder: MeshTxBuilder;
  script: PlutusScript;
  proposalUtxo: UTxO;
  /**
   * The settings UTxO, required only by actions that read governance
   * parameters (Cosign, TallyVotes); the rest resolve none on-chain.
   */
  settingsUtxo?: UTxO;
  /** The spent proposal's state (for phase-boundary derivation). */
  datum: ProposalDatum;
  /** Wall-clock used for lower-bound validity intervals (POSIX ms). */
  now: number;
  utxos: UTxO[];
  changeAddress: string;
  collateralUtxo: UTxO;
  network?: Network;
  customSlotConfig?: SlotConfig;
}

/**
 * Spend a proposal UTxO with `redeemer` and reproduce it with
 * `continuationDatum` (or close it entirely, burning the NFT, when
 * `continuationDatum` is null).
 */
async function buildProposalSpend(
  p: ProposalSpendParams,
  redeemer: ProposalRedeemer,
  continuationDatum: ProposalDatum | null,
  winnerEffect?: WinnerEffect,
): Promise<string> {
  const network = p.network ?? "preprod";
  const networkId = networkIdOf(network);
  const policyId = resolveScriptHash(p.script.code, p.script.version);
  const tokenName = nftNameOf(p.proposalUtxo, policyId);
  const bounds = phaseBounds(p.datum);

  p.txBuilder
    .spendingPlutusScriptV3()
    .txIn(
      p.proposalUtxo.input.txHash,
      p.proposalUtxo.input.outputIndex,
      p.proposalUtxo.output.amount,
      p.proposalUtxo.output.address,
    )
    .txInInlineDatumPresent()
    .txInRedeemerValue(proposalRedeemerToData(redeemer))
    .txInScript(p.script.code);

  if (p.settingsUtxo) {
    p.txBuilder.readOnlyTxInReference(
      p.settingsUtxo.input.txHash,
      p.settingsUtxo.input.outputIndex,
    );
  }

  if (continuationDatum) {
    p.txBuilder
      .txOut(
        proposalScriptAddress(p.script, networkId),
        nftValue(p.script, tokenName),
      )
      .txOutInlineDatumValue(proposalDatumToData(continuationDatum));
  } else {
    p.txBuilder
      .mintPlutusScriptV3()
      .mint("-1", policyId, tokenName)
      .mintRedeemerValue(burnProposalRedeemer())
      .mintingScript(p.script.code);
  }

  // Each action has its own validity-interval requirement (see proposal/spend.ak).
  if (redeemer.kind === "AcceptDraft") {
    p.txBuilder.invalidHereafter(
      slotBound(network, bounds.draftEnd, p.customSlotConfig).slot,
    );
  } else if (
    redeemer.kind === "RejectDraft" ||
    redeemer.kind === "EndVotingStage" ||
    redeemer.kind === "EndProposal"
  ) {
    p.txBuilder.invalidBefore(
      slotBound(network, p.now, p.customSlotConfig).slot,
    );
  }

  // The winning effect runs as a withdraw-0 alongside the proposal closure,
  // whose `EndProposal { winner }` redeemer declares the effect's hash. The
  // effect's own redeemer is its private interface and is ignored by the
  // reference candidate.
  if (redeemer.kind === "EndProposal" && winnerEffect) {
    const effectHash = resolveScriptHash(
      winnerEffect.script.code,
      winnerEffect.script.version,
    );
    p.txBuilder
      .withdrawalPlutusScriptV3()
      .withdrawal(serializeRewardAddress(effectHash, true, networkId), "0")
      .withdrawalScript(winnerEffect.script.code)
      .withdrawalRedeemerValue(pollEffectWithdrawalRedeemer());
  }

  return finalizeTx(p.txBuilder, {
    collateral: p.collateralUtxo,
    changeAddress: p.changeAddress,
    utxos: p.utxos,
  });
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

export async function buildCosignProposalTx(
  p: CosignProposalParams,
): Promise<string> {
  const network = p.network ?? "preprod";
  const networkId = networkIdOf(network);
  const policyId = resolveScriptHash(p.script.code, p.script.version);
  const tokenName = nftNameOf(p.proposalUtxo, policyId);
  const authorizer = p.stakeDatum.delegatee ?? p.stakeDatum.owner;

  if (authorizer.kind === "key") {
    p.txBuilder.requiredSignerHash(authorizer.hash);
  }

  p.txBuilder
    .spendingPlutusScriptV3()
    .txIn(
      p.proposalUtxo.input.txHash,
      p.proposalUtxo.input.outputIndex,
      p.proposalUtxo.output.amount,
      p.proposalUtxo.output.address,
    )
    .txInInlineDatumPresent()
    .txInRedeemerValue(proposalRedeemerToData({ kind: "Cosign" }))
    .txInScript(p.script.code)
    .readOnlyTxInReference(
      p.settingsUtxo.input.txHash,
      p.settingsUtxo.input.outputIndex,
    )
    .txOut(
      proposalScriptAddress(p.script, networkId),
      nftValue(p.script, tokenName),
    )
    .txOutInlineDatumValue(proposalDatumToData(p.proposalDatum))
    .spendingPlutusScriptV3()
    .txIn(
      p.stakeUtxo.input.txHash,
      p.stakeUtxo.input.outputIndex,
      p.stakeUtxo.output.amount,
      p.stakeUtxo.output.address,
    )
    .txInInlineDatumPresent()
    .txInRedeemerValue(
      stakeRedeemerToData({ kind: "CosignProposal", proposalId: tokenName }),
    )
    .txInScript(p.stakeScript.code)
    .txOut(
      stakeScriptAddress(p.stakeScript, networkId),
      p.stakeUtxo.output.amount,
    )
    .txOutInlineDatumValue(stakePositionDatumToData(p.stakeDatum));

  // Cosigning must close before the draft window does (see proposal/spend.ak).
  return await p.txBuilder
    .invalidHereafter(
      slotBound(network, phaseBounds(p.datum).draftEnd, p.customSlotConfig)
        .slot,
    )
    .txInCollateral(
      p.collateralUtxo.input.txHash,
      p.collateralUtxo.input.outputIndex,
      p.collateralUtxo.output.amount,
      p.collateralUtxo.output.address,
    )
    .changeAddress(p.changeAddress)
    .selectUtxosFrom(p.utxos)
    .complete();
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

export async function buildAcceptDraftTx(
  p: SimpleProposalParams,
): Promise<string> {
  return buildProposalSpend(p, { kind: "AcceptDraft" }, p.continuationDatum);
}

export async function buildRejectDraftTx(
  p: ProposalSpendParams,
): Promise<string> {
  return buildProposalSpend(p, { kind: "RejectDraft" }, null);
}

export async function buildEndVotingStageTx(
  p: SimpleProposalParams,
): Promise<string> {
  return buildProposalSpend(p, { kind: "EndVotingStage" }, p.continuationDatum);
}

export async function buildEndProposalTx(
  p: EndProposalParams,
): Promise<string> {
  const winner = p.winnerEffect
    ? resolveScriptHash(
        p.winnerEffect.script.code,
        p.winnerEffect.script.version,
      )
    : null;
  return buildProposalSpend(
    p,
    { kind: "EndProposal", winner },
    null,
    p.winnerEffect,
  );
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

export async function buildTallyTx(p: TallyParams): Promise<string> {
  const network = p.network ?? "preprod";
  const networkId = networkIdOf(network);
  const policyId = resolveScriptHash(p.script.code, p.script.version);
  const tokenName = nftNameOf(p.proposalUtxo, policyId);
  const votePolicy = resolveScriptHash(p.voteScript.code, p.voteScript.version);
  const bounds = phaseBounds(p.datum);

  /**
   * Per vote: spend with `TallyVote { out_idx }` and emit the refund output
   * it declares — pure lovelace (>= the vote UTxO's), tagged with the vote's
   * own output reference as inline datum, addressed to the stake owner (see
   * `dao/vote/spend.ak`). Refunds are the first N explicit outputs, so vote i
   * refunds at out_idx i (same explicit-output-order assumption as
   * `MintVote { out_idx: 0 }`).
   */
  for (const [i, { voteUtxo }] of p.votes.entries()) {
    p.txBuilder
      .spendingPlutusScriptV3()
      .txIn(
        voteUtxo.input.txHash,
        voteUtxo.input.outputIndex,
        voteUtxo.output.amount,
        voteUtxo.output.address,
      )
      .txInInlineDatumPresent()
      .txInRedeemerValue(tallyVoteRedeemer(i))
      .txInScript(p.voteScript.code);
  }

  const voteNfts = new Set<string>();
  for (const { voteUtxo } of p.votes) {
    for (const a of voteUtxo.output.amount) {
      if (a.unit !== "lovelace" && a.unit.startsWith(votePolicy)) {
        voteNfts.add(a.unit.slice(votePolicy.length));
      }
    }
  }

  if (voteNfts.size > 0) {
    // One fully-specified mint item per burned NFT: Mesh's queueMint merges
    // same-policy items with identical redeemer/script, but every `.mint()`
    // must already carry its script info (queueing the previous item).
    for (const name of voteNfts) {
      p.txBuilder
        .mintPlutusScriptV3()
        .mint("-1", votePolicy, name)
        .mintRedeemerValue(burnVotesRedeemer())
        .mintingScript(p.voteScript.code);
    }
  }

  for (const { voteUtxo, ownerAddress } of p.votes) {
    // Refund the vote artifact's ada (minus the NFT, which this tx burns):
    // pure lovelace, tagged with the vote's own output reference.
    const refund = voteUtxo.output.amount.filter(
      (a) => a.unit === "lovelace" || !a.unit.startsWith(votePolicy),
    );
    p.txBuilder
      .txOut(ownerAddress, refund)
      .txOutInlineDatumValue(outputRefToData(voteUtxo.input));
  }

  p.txBuilder
    .spendingPlutusScriptV3()
    .txIn(
      p.proposalUtxo.input.txHash,
      p.proposalUtxo.input.outputIndex,
      p.proposalUtxo.output.amount,
      p.proposalUtxo.output.address,
    )
    .txInInlineDatumPresent()
    .txInRedeemerValue(proposalRedeemerToData({ kind: "TallyVotes" }))
    .txInScript(p.script.code)
    .readOnlyTxInReference(
      p.settingsUtxo.input.txHash,
      p.settingsUtxo.input.outputIndex,
    )
    .txOut(
      proposalScriptAddress(p.script, networkId),
      nftValue(p.script, tokenName),
    )
    .txOutInlineDatumValue(proposalDatumToData(p.continuationDatum));

  return await p.txBuilder
    .invalidHereafter(
      slotBound(network, bounds.tallyEnd, p.customSlotConfig).slot,
    )
    .txInCollateral(
      p.collateralUtxo.input.txHash,
      p.collateralUtxo.input.outputIndex,
      p.collateralUtxo.output.amount,
      p.collateralUtxo.output.address,
    )
    .changeAddress(p.changeAddress)
    .selectUtxosFrom(p.utxos)
    .complete();
}
