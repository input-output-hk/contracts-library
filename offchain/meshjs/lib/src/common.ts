/**
 * Shared types and functions used across multiple contracts.
 */

import {
  type Data,
  deserializeAddress,
  mConStr0,
  mConStr1,
  resolveDataHash,
  type TxBuilder,
  type TxInput,
  type UTxO,
} from "@meshsdk/core";

/**
 * A beneficiary credential. A `key` credential authorizes by signing;
 * a `script` credential authorizes by being invoked (withdraw-0).
 * Hashes are hex strings (Blake2b-224, 28 bytes / 56 hex chars).
 */
export type Credential =
  | { kind: "key"; hash: string }
  | { kind: "script"; hash: string };

/** Encode a Credential to CBOR Data (mirrors Aiken's flat format). */
export function credentialToData(c: Credential): Data {
  return c.kind === "key" ? mConStr0([c.hash]) : mConStr1([c.hash]);
}

/**
 * Encode a bech32 address as the Aiken `cardano/address.Address` Data:
 * `Constr 0 [payment_credential, Option<StakeCredential>]`. The network id is
 * not part of the Plutus representation. Pointer-stake addresses are not
 * supported (they carry no inline stake credential to encode).
 */
export function addressToData(bech32: string): Data {
  const {
    pubKeyHash,
    scriptHash,
    stakeCredentialHash,
    stakeScriptCredentialHash,
  } = deserializeAddress(bech32);
  if (!pubKeyHash && !scriptHash) {
    throw new Error(`Cannot decode the payment credential of ${bech32}.`);
  }

  const payment = credentialToData(
    scriptHash
      ? { kind: "script", hash: scriptHash }
      : { kind: "key", hash: pubKeyHash },
  );

  // Some(Inline(credential)) = Constr0 [Constr0 [credential]]; None = Constr1 [].
  const stake =
    stakeCredentialHash || stakeScriptCredentialHash
      ? mConStr0([
          mConStr0([
            credentialToData(
              stakeScriptCredentialHash
                ? { kind: "script", hash: stakeScriptCredentialHash }
                : { kind: "key", hash: stakeCredentialHash },
            ),
          ]),
        ])
      : mConStr1([]);

  return mConStr0([payment, stake]);
}

/** The amount of lovelace in 1 ADA. */
export const ADA = 1_000_000n;

/** Plutus `Option<T>` as CBOR: `Constr 1 []` when null, `Constr 0 [t]` otherwise. */
export function option<T>(value: T | null, wrap: (v: T) => Data): Data {
  return value === null ? mConStr1([]) : mConStr0([wrap(value)]);
}

/**
 * The unique NFT name an on-chain script derives from a consumed output
 * reference: `blake2b_256(serialise_data(ref))`. Mirrors `nft_name_from_ref`
 * in `contracts_library/dao/utils.ak`.
 */
export function nftNameFromRef(ref: TxInput): string {
  return resolveDataHash(mConStr0([ref.txHash, ref.outputIndex]));
}

/**
 * The start (POSIX ms) of the slot containing `time`, on the builder's
 * network. A validity bound at a slot start is kept exactly when the builder
 * converts it to a slot, so a validator that compares a bound with a datum
 * field sees the value written there.
 */
export function slotStart(
  txBuilder: Pick<TxBuilder, "slotAt" | "timeAt">,
  time: number,
): number {
  return txBuilder.timeAt(txBuilder.slotAt(time));
}

/** The NFT token name held by `utxo` under `policyId`, or "" if none. */
export function nftNameOf(utxo: UTxO, policyId: string): string {
  const unit = utxo.output.amount
    .map((a) => a.unit)
    .find((u) => u !== "lovelace" && u.startsWith(policyId));
  return unit ? unit.slice(policyId.length) : "";
}
