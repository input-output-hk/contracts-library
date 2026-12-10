/**
 * End-to-end tests for the settings contract against a Yaci DevKit devnet.
 *
 * Happy paths: mint → propose → apply → close.
 * Attack paths verify both off-chain guards and on-chain validator checks.
 */

import {
  applyParts,
  applyRedeemer,
  closeParts,
  closeRedeemer,
  launchParts,
  proposeParts,
  SETTINGS_TOKEN_NAME,
  type SettingsDatum,
  type SettingsParams,
  settingsDatumToData,
  settingsScript,
  settingsScriptAddress,
  settingsTypedScript,
} from "@contracts-library/meshjs";
import {
  type Data,
  mConStr0,
  mConStr1,
  resolveScriptHash,
  type SlotConfig,
  type TxInput,
  type UTxO,
  unixTimeToEnclosingSlot,
} from "@meshsdk/core";
import { beforeAll, describe, expect, it } from "vitest";
import {
  type Account,
  buildWith,
  chainNowMs,
  devnetSlotConfig,
  finishRawTx,
  fundedAccount,
  makeProvider,
  NETWORK_ID,
  newTxBuilder,
  REACHABLE,
  scriptOutputOf,
  signAndSubmit,
  waitForTx,
  waitUntilChainTimeMs,
} from "../src/devnet";

const VALUE_A: Data = mConStr0([1n]);
const VALUE_B: Data = mConStr0([2n]);

// Short propose validity window (slots) for fast devnet rounds; passed as
// `validityWindowSlots` below so the expected `nextApply` mirrors the builder.
const PROPOSE_WINDOW_SLOTS = 10;

describe.skipIf(!REACHABLE)("settings e2e (Yaci devnet)", () => {
  let provider: ReturnType<typeof makeProvider>;
  let slotConfig: SlotConfig;

  beforeAll(async () => {
    provider = makeProvider();
    slotConfig = await devnetSlotConfig();
  });

  async function setup(
    scriptFactory: (
      params: SettingsParams,
    ) => ReturnType<typeof settingsScript> = settingsScript,
  ): Promise<{
    proposer: Account;
    applier: Account;
    seedUtxo: TxInput;
    script: ReturnType<typeof settingsScript>;
    scriptAddr: string;
    applyDelay: number;
  }> {
    const proposer = await fundedAccount(provider);
    const applier = await fundedAccount(provider);

    const seedUtxos = await applier.wallet.getUtxos();
    const seed = seedUtxos[0];

    const params: SettingsParams = {
      seedUtxo: seed.input,
      proposeAuth: { kind: "key", hash: proposer.keyHash },
      applyAuth: { kind: "key", hash: applier.keyHash },
      applyDelay: 4_000,
      settingsTokenName: SETTINGS_TOKEN_NAME,
    };

    const script = scriptFactory(params);
    const scriptAddr = settingsScriptAddress(script, NETWORK_ID);

    return {
      proposer,
      applier,
      seedUtxo: seed.input,
      script,
      scriptAddr,
      applyDelay: params.applyDelay,
    };
  }

  function initialDatum(current: Data = VALUE_A): SettingsDatum {
    return {
      current,
      next: null,
      nextApply: null,
    };
  }

  async function launchSettings(
    ctx: Awaited<ReturnType<typeof setup>>,
    datum: SettingsDatum = initialDatum(),
  ): Promise<UTxO> {
    const seedUtxo = (await ctx.applier.wallet.getUtxos()).find(
      (u) =>
        u.input.txHash === ctx.seedUtxo.txHash &&
        u.input.outputIndex === ctx.seedUtxo.outputIndex,
    );
    if (!seedUtxo)
      throw new Error("seed utxo not found in the applier's wallet");

    const mintTx = await buildWith(
      provider,
      ctx.applier,
      launchParts({
        script: ctx.script,
        seedUtxo,
        datum,
        applyAuth: { kind: "key", hash: ctx.applier.keyHash },
      }),
    );

    const mintHash = await signAndSubmit(ctx.applier, mintTx);
    await waitForTx(provider, mintHash);
    return await scriptOutputOf(provider, mintHash, ctx.scriptAddr);
  }

  async function proposeSettings(p: {
    ctx: Awaited<ReturnType<typeof setup>>;
    settingsUtxo: UTxO;
    datum: SettingsDatum;
    newValue?: Data;
  }): Promise<{
    proposeNow: number;
    proposedDatum: SettingsDatum;
    proposedUtxo: UTxO;
  }> {
    const proposeNow = await chainNowMs();
    const lowerSlot = unixTimeToEnclosingSlot(proposeNow, slotConfig);
    // Mirrors the builder's anchor: the validator reads the exclusive validity
    // upper bound — the start ms of the slot after the window's last slot.
    const nextApply =
      slotConfig.zeroTime +
      (lowerSlot + PROPOSE_WINDOW_SLOTS + 1) * slotConfig.slotLength +
      p.ctx.applyDelay;
    const proposeTx = await buildWith(
      provider,
      p.ctx.proposer,
      proposeParts({
        script: p.ctx.script,
        settingsUtxo: p.settingsUtxo,
        datum: p.datum,
        newValue: p.newValue ?? VALUE_B,
        validFrom: proposeNow,
        proposeAuth: { kind: "key", hash: p.ctx.proposer.keyHash },
        applyDelay: p.ctx.applyDelay,
        ttlMs: PROPOSE_WINDOW_SLOTS * 1000,
      }),
    );

    const proposeHash = await signAndSubmit(p.ctx.proposer, proposeTx);
    await waitForTx(provider, proposeHash);
    const proposedUtxo = await scriptOutputOf(
      provider,
      proposeHash,
      p.ctx.scriptAddr,
    );

    return {
      proposeNow,
      proposedDatum: {
        current: p.datum.current,
        next: p.newValue ?? VALUE_B,
        nextApply,
      },
      proposedUtxo,
    };
  }

  /** Assert a settings UTxO sits at the script address and holds the NFT. */
  function assertSettingsUtxo(
    utxo: UTxO,
    ctx: Awaited<ReturnType<typeof setup>>,
  ): void {
    expect(utxo.output.address).toBe(ctx.scriptAddr);

    const policyId = resolveScriptHash(ctx.script.code, ctx.script.version);
    const nft = utxo.output.amount.find(
      (a) => a.unit === policyId + SETTINGS_TOKEN_NAME,
    );
    expect(nft).toBeDefined();
    expect(nft?.quantity).toBe("1");
  }

  async function launchAndProposeSettings(p: {
    ctx: Awaited<ReturnType<typeof setup>>;
    datum?: SettingsDatum;
    newValue?: Data;
  }): Promise<{
    proposeNow: number;
    proposedDatum: SettingsDatum;
    proposedUtxo: UTxO;
    settingsUtxo: UTxO;
  }> {
    const datum = p.datum ?? initialDatum();
    const settingsUtxo = await launchSettings(p.ctx, datum);
    const proposed = await proposeSettings({
      ctx: p.ctx,
      settingsUtxo,
      datum,
      newValue: p.newValue,
    });

    return {
      ...proposed,
      settingsUtxo,
    };
  }

  /** A raw, possibly-malicious spend of a settings UTxO (apply redeemer). */
  async function rawApply(p: {
    signer: Account;
    script: ReturnType<typeof settingsScript>;
    scriptAddr: string;
    settingsUtxo: UTxO;
    datum: SettingsDatum;
    validityNow: number;
    outputIndex: number;
    requiredSigner?: string;
  }): Promise<string> {
    const tb = newTxBuilder(provider);

    tb.spendingPlutusScriptV3()
      .txIn(
        p.settingsUtxo.input.txHash,
        p.settingsUtxo.input.outputIndex,
        p.settingsUtxo.output.amount,
        p.settingsUtxo.output.address,
      )
      .txInInlineDatumPresent()
      .txInRedeemerValue(applyRedeemer(p.outputIndex))
      .txInScript(p.script.code);

    tb.txOut(p.scriptAddr, p.settingsUtxo.output.amount).txOutInlineDatumValue(
      settingsDatumToData(p.datum),
    );

    tb.invalidBefore(unixTimeToEnclosingSlot(p.validityNow, slotConfig));
    if (p.requiredSigner) tb.requiredSignerHash(p.requiredSigner);

    return finishRawTx(provider, tb, p.signer);
  }

  /** A raw close attempt that intentionally omits mint/burn. */
  async function rawClose(p: {
    signer: Account;
    script: ReturnType<typeof settingsScript>;
    settingsUtxo: UTxO;
    requiredSigner?: string;
  }): Promise<string> {
    const tb = newTxBuilder(provider);

    tb.spendingPlutusScriptV3()
      .txIn(
        p.settingsUtxo.input.txHash,
        p.settingsUtxo.input.outputIndex,
        p.settingsUtxo.output.amount,
        p.settingsUtxo.output.address,
      )
      .txInInlineDatumPresent()
      .txInRedeemerValue(closeRedeemer())
      .txInScript(p.script.code);

    if (p.requiredSigner) tb.requiredSignerHash(p.requiredSigner);

    return finishRawTx(provider, tb, p.signer);
  }

  // ----------------------------------------------------------- happy paths

  it("mints a settings UTxO", async () => {
    const ctx = await setup();
    const settingsUtxo = await launchSettings(ctx, initialDatum());
    expect(settingsUtxo).toBeDefined();
    assertSettingsUtxo(settingsUtxo, ctx);
  });

  it("mints, proposes, applies, and closes", async () => {
    const ctx = await setup();

    // 1 + 2. Mint and Propose
    const { proposedDatum, proposedUtxo } = await launchAndProposeSettings({
      ctx,
      newValue: VALUE_B,
    });

    // 3. Wait and Apply
    if (proposedDatum.nextApply === null) {
      throw new Error("propose did not set next_apply");
    }
    await waitUntilChainTimeMs(proposedDatum.nextApply + 2_000);
    const applyNow = await chainNowMs();

    const applyTx = await buildWith(
      provider,
      ctx.applier,
      applyParts({
        script: ctx.script,
        settingsUtxo: proposedUtxo,
        datum: proposedDatum,
        validFrom: applyNow,
        applyAuth: { kind: "key", hash: ctx.applier.keyHash },
      }),
    );
    const applyHash = await signAndSubmit(ctx.applier, applyTx);
    await waitForTx(provider, applyHash);
    const appliedUtxo = await scriptOutputOf(
      provider,
      applyHash,
      ctx.scriptAddr,
    );
    expect(appliedUtxo).toBeDefined();

    // 4. Close
    const closeTx = await buildWith(
      provider,
      ctx.applier,
      closeParts({
        script: ctx.script,
        settingsUtxo: appliedUtxo,
        applyAuth: { kind: "key", hash: ctx.applier.keyHash },
      }),
    );
    const closeHash = await signAndSubmit(ctx.applier, closeTx);
    await waitForTx(provider, closeHash);

    const outs = await provider.fetchUTxOs(closeHash);
    expect(outs.some((u) => u.output.address === ctx.scriptAddr)).toBe(false);
  });

  // ----------------------------------------------------------- attack paths

  it("rejects raw apply before next_apply", async () => {
    const ctx = await setup();
    const { proposeNow, proposedDatum, proposedUtxo } =
      await launchAndProposeSettings({
        ctx,
        newValue: VALUE_B,
      });

    await expect(
      rawApply({
        signer: ctx.applier,
        script: ctx.script,
        scriptAddr: ctx.scriptAddr,
        settingsUtxo: proposedUtxo,
        datum: proposedDatum,
        validityNow: proposeNow + 1_000,
        outputIndex: 0,
        requiredSigner: ctx.applier.keyHash,
      }),
    ).rejects.toThrow();
  });

  it("rejects raw apply with no pending proposal", async () => {
    const ctx = await setup();
    const datum = initialDatum();
    const settingsUtxo = await launchSettings(ctx, datum);

    await expect(
      rawApply({
        signer: ctx.applier,
        script: ctx.script,
        scriptAddr: ctx.scriptAddr,
        settingsUtxo,
        datum,
        validityNow: await chainNowMs(),
        outputIndex: 0,
        requiredSigner: ctx.applier.keyHash,
      }),
    ).rejects.toThrow();
  });

  it("rejects propose with same value as current", async () => {
    const ctx = await setup();
    const datum = initialDatum();
    const settingsUtxo = await launchSettings(ctx, datum);

    await expect(
      (async () =>
        buildWith(
          provider,
          ctx.proposer,
          proposeParts({
            script: ctx.script,
            settingsUtxo,
            datum,
            newValue: VALUE_A,
            validFrom: await chainNowMs(),
            proposeAuth: { kind: "key", hash: ctx.proposer.keyHash },
            applyDelay: ctx.applyDelay,
          }),
        ))(),
    ).rejects.toThrow();
  });

  it("rejects propose signed by a non-proposer credential", async () => {
    const ctx = await setup();
    const datum = initialDatum();
    const settingsUtxo = await launchSettings(ctx, datum);

    // The script is parameterized with proposer key hash; proposing with
    // applier auth can reject during builder evaluation (before submission).
    await expect(
      (async () =>
        buildWith(
          provider,
          ctx.applier,
          proposeParts({
            script: ctx.script,
            settingsUtxo,
            datum,
            newValue: VALUE_B,
            validFrom: await chainNowMs(),
            proposeAuth: { kind: "key", hash: ctx.applier.keyHash },
            applyDelay: ctx.applyDelay,
          }),
        ))(),
    ).rejects.toThrow();
  });

  it("rejects raw apply with an invalid continuation output index", async () => {
    const ctx = await setup();
    const { proposedDatum, proposedUtxo } = await launchAndProposeSettings({
      ctx,
      newValue: VALUE_B,
    });

    if (proposedDatum.nextApply === null) {
      throw new Error("propose did not set next_apply");
    }
    await waitUntilChainTimeMs(proposedDatum.nextApply + 2_000);
    const now = await chainNowMs();

    // outputIndex = 1 points to a non-continuation output in this tx layout.
    await expect(
      rawApply({
        signer: ctx.applier,
        script: ctx.script,
        scriptAddr: ctx.scriptAddr,
        settingsUtxo: proposedUtxo,
        datum: {
          current: VALUE_B,
          next: null,
          nextApply: null,
        },
        validityNow: now,
        outputIndex: 1,
        requiredSigner: ctx.applier.keyHash,
      }),
    ).rejects.toThrow();
  });

  it("rejects close without burning the settings NFT", async () => {
    const ctx = await setup();
    const settingsUtxo = await launchSettings(ctx, initialDatum());

    await expect(
      rawClose({
        signer: ctx.applier,
        script: ctx.script,
        settingsUtxo,
        requiredSigner: ctx.applier.keyHash,
      }),
    ).rejects.toThrow();
  });

  // ---------------------------------------------------------------------------
  // `validate_datum` with a concrete shape (`settings_typed` fork).
  //
  // The reference validator ships `validate_datum = True` (spec §7), so R7 is
  // untestable with it. `settings_typed` requires the setting value to be a
  // single-field constructor `Constr(0, [_])`. These cases exercise the launch
  // (M4) and propose (P4) paths of that predicate; apply-time validation (A5)
  // is inherently covered by propose, since a pending `next` is already
  // validated when it is proposed.
  describe("settings_typed (validate_datum requires Constr(0, [_]))", () => {
    async function setupTyped() {
      return setup(settingsTypedScript);
    }

    // ---- happy paths -------------------------------------------------------

    it("mints a typed instance with an in-shape value", async () => {
      const ctx = await setupTyped();
      const settingsUtxo = await launchSettings(ctx, initialDatum());
      expect(settingsUtxo).toBeDefined();
      assertSettingsUtxo(settingsUtxo, ctx);
    });

    it("proposes an in-shape value on a typed instance", async () => {
      const ctx = await setupTyped();
      const { proposedUtxo } = await launchAndProposeSettings({
        ctx,
        newValue: VALUE_B,
      });
      expect(proposedUtxo).toBeDefined();
    });

    it("mints, proposes, applies, and closes a typed instance", async () => {
      const ctx = await setupTyped();

      const { proposedDatum, proposedUtxo } = await launchAndProposeSettings({
        ctx,
        newValue: VALUE_B,
      });

      if (proposedDatum.nextApply === null) {
        throw new Error("propose did not set next_apply");
      }
      await waitUntilChainTimeMs(proposedDatum.nextApply + 2_000);
      const applyNow = await chainNowMs();

      const applyTx = await buildWith(
        provider,
        ctx.applier,
        applyParts({
          script: ctx.script,
          settingsUtxo: proposedUtxo,
          datum: proposedDatum,
          validFrom: applyNow,
          applyAuth: { kind: "key", hash: ctx.applier.keyHash },
        }),
      );
      const applyHash = await signAndSubmit(ctx.applier, applyTx);
      await waitForTx(provider, applyHash);
      const appliedUtxo = await scriptOutputOf(
        provider,
        applyHash,
        ctx.scriptAddr,
      );
      expect(appliedUtxo).toBeDefined();

      const closeTx = await buildWith(
        provider,
        ctx.applier,
        closeParts({
          script: ctx.script,
          settingsUtxo: appliedUtxo,
          applyAuth: { kind: "key", hash: ctx.applier.keyHash },
        }),
      );
      const closeHash = await signAndSubmit(ctx.applier, closeTx);
      await waitForTx(provider, closeHash);

      const outs = await provider.fetchUTxOs(closeHash);
      expect(outs.some((u) => u.output.address === ctx.scriptAddr)).toBe(false);
    });

    // ---- R7: invalid setting value ----------------------------------------

    it("rejects a typed launch whose current value is a bare int (not Constr(0,[_]))", async () => {
      const ctx = await setupTyped();
      const datum: SettingsDatum = {
        current: 1n,
        next: null,
        nextApply: null,
      };

      await expect(launchSettings(ctx, datum)).rejects.toThrow();
    });

    it("rejects a typed launch whose current value has the wrong constructor index", async () => {
      const ctx = await setupTyped();
      const datum: SettingsDatum = {
        current: mConStr1([1n]), // Constr(1, [1]) — not Constr(0, [_])
        next: null,
        nextApply: null,
      };

      await expect(launchSettings(ctx, datum)).rejects.toThrow();
    });

    it("rejects a typed launch whose current value is an empty constructor", async () => {
      const ctx = await setupTyped();
      const datum: SettingsDatum = {
        current: mConStr0([]), // Constr(0, []) — right index, wrong arity
        next: null,
        nextApply: null,
      };

      await expect(launchSettings(ctx, datum)).rejects.toThrow();
    });

    it("rejects a typed launch whose current value is a multi-field constructor", async () => {
      const ctx = await setupTyped();
      const datum: SettingsDatum = {
        current: mConStr0([1n, 2n]), // Constr(0, [1, 2]) — right index, wrong arity
        next: null,
        nextApply: null,
      };

      await expect(launchSettings(ctx, datum)).rejects.toThrow();
    });

    it("rejects a typed propose whose new value is out of shape", async () => {
      const ctx = await setupTyped();
      const settingsUtxo = await launchSettings(ctx, initialDatum());

      await expect(
        (async () =>
          buildWith(
            provider,
            ctx.proposer,
            proposeParts({
              script: ctx.script,
              settingsUtxo,
              datum: initialDatum(),
              newValue: 1n, // not Constr(0, [_])
              validFrom: await chainNowMs(),
              proposeAuth: { kind: "key", hash: ctx.proposer.keyHash },
              applyDelay: ctx.applyDelay,
            }),
          ))(),
      ).rejects.toThrow();
    });

    it("rejects a typed propose whose new value has the wrong constructor index", async () => {
      const ctx = await setupTyped();
      const settingsUtxo = await launchSettings(ctx, initialDatum());

      await expect(
        (async () =>
          buildWith(
            provider,
            ctx.proposer,
            proposeParts({
              script: ctx.script,
              settingsUtxo,
              datum: initialDatum(),
              newValue: mConStr1([1n]), // Constr(1, [1]) — not Constr(0, [_])
              validFrom: await chainNowMs(),
              proposeAuth: { kind: "key", hash: ctx.proposer.keyHash },
              applyDelay: ctx.applyDelay,
            }),
          ))(),
      ).rejects.toThrow();
    });

    it("rejects a typed propose whose new value is an empty constructor", async () => {
      const ctx = await setupTyped();
      const settingsUtxo = await launchSettings(ctx, initialDatum());

      await expect(
        (async () =>
          buildWith(
            provider,
            ctx.proposer,
            proposeParts({
              script: ctx.script,
              settingsUtxo,
              datum: initialDatum(),
              newValue: mConStr0([]), // Constr(0, []) — right index, wrong arity
              validFrom: await chainNowMs(),
              proposeAuth: { kind: "key", hash: ctx.proposer.keyHash },
              applyDelay: ctx.applyDelay,
            }),
          ))(),
      ).rejects.toThrow();
    });

    it("rejects a typed propose whose new value is a multi-field constructor", async () => {
      const ctx = await setupTyped();
      const settingsUtxo = await launchSettings(ctx, initialDatum());

      await expect(
        (async () =>
          buildWith(
            provider,
            ctx.proposer,
            proposeParts({
              script: ctx.script,
              settingsUtxo,
              datum: initialDatum(),
              newValue: mConStr0([1n, 2n]), // Constr(0, [1, 2]) — right index, wrong arity
              validFrom: await chainNowMs(),
              proposeAuth: { kind: "key", hash: ctx.proposer.keyHash },
              applyDelay: ctx.applyDelay,
            }),
          ))(),
      ).rejects.toThrow();
    });

    // ---- contrast control --------------------------------------------------

    it("accepts the same out-of-shape value under the reference (untyped) validator", async () => {
      // Control: `settings_typed` differs from `settings` only in its
      // `validate_datum`. If the reference validator also rejected a bare-int
      // `current`, the rejection above would be from shared machinery, not the
      // predicate. Here we prove the reference validator accepts it.
      const ctx = await setup(settingsScript);
      const settingsUtxo = await launchSettings(ctx, {
        current: 1n,
        next: null,
        nextApply: null,
      });
      expect(settingsUtxo).toBeDefined();
      assertSettingsUtxo(settingsUtxo, ctx);
    });
  });
});
