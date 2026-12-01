# Phase 2 property coverage

The CLI reports a separate result for each admitted validator, property and transaction model. The bank contains ten registered properties, eleven transaction models and twenty-four pairings. Other Lean definitions below support property authors and have separate validation.

| Candidate | Scope and evidence |
| --- | --- |
| [UP-000](UP000/README.md) | An accepted model-valid example exists at 1,000,000 CEK steps. TxM-010 binds the spending credential to the supplied validator. TxM-011 additionally allows one signer-controlled input. |
| [UP-001](UP001/README.md) | Six purpose families check nonacceptance on undeclared purposes at 5,000,000 steps. Exhaustion satisfies this rule. An accepting model context needs a separate ledger reachability check. |
| [UP-002](../docs/UP002.md) | A common unsigned-spend statement recovers four historical claims. Witnesses establish applicability on two vault hashes. A family-inclusion proof transfers the original normal-vault claim under the original domain and evaluator. |
| [UP-004](UP004/README.md) | Explicit rejection exists within the selected family and 1,000,000 steps. A solver-confirmed FAIL prompts review of that family. A second input can supply a rejection through an input-count condition alone. |
| [UP-005](UP005/README.md) | A supplied encoding family and spending-context builder express eight historical malformed-redeemer cases. The reference cases check bounded nonacceptance. The stronger claim checks redeemer binding and the own spending-map entry, requires a valid example, and asks for explicit rejection of each valid member. A compiled-validator result for that stronger claim remains open. |
| [UP-006](UP006/README.md) | Every output returning to the payment script must carry a conforming inline datum. The reference vesting example refutes the instance. The reusable rule separates missing inline data from a decoder failure across the entire output list. |
| [UP-007](UP007/README.md) | The reference Claim falsifies the registered staking-credential mutation rule with applicability established. A direct preservation rule needs a protocol-supplied continuation relation. |
| [UP-008](UP008/README.md) | Reference Claim accepts the fixed funded junk-asset mutation. A separate model-level cap counts distinct positive non-ADA policy/name pairs in each return output. The protocol supplies the cap. |
| [UP-009](UP009/Tests/Standalone/README.md) | Hashed-datum spending remains unresolved. The last attempt stopped during concrete datum serialization before the symbolic obligations. |
| [UP-010](UP010/README.md) | The payment specification sums obligations for each full recipient address and asset across distinct spent inputs. A protocol supplies the action-specific obligations. Applicability needs an accepted funded batch and a possible shortfall on a shared payment key in the same family. |
| [UP-011](UP011/README.md) | The registered rule checks one continuation's payment credential under the original guards. Restricting a claim to a fixed script hash needs a fresh applicability witness at that hash. |
| [UP-012](UP012/README.md) | The baseline checks removing the first signer. The extended rule addresses an existing signer by position. Single-signer models support dependence on that signer. A protocol determines which key is authorized. |
| [UP-013](UP013/README.md) | Removing only the lower time bound preserves the upper bound. This recovers the registered mutation on Claim and Cancel, whose upper bound is infinite. |
| [UP-014](UP014/README.md) | The replacement-datum encoder determines the mutation family and its applicability. The original empty-asset vesting replacement recovers the existing Claim check. Other encodings require a justified replacement policy. |
| [UP-015](UP015/README.md) | A proof of permutation ensures an output reordering preserves multiplicities. The existing check uses reversal and a nonidentity witness. A single output has no nonidentity permutation. Indexed redeemers need an explicit protocol policy. |
| [UP-016](../Standalone/Settings/README.md) | Concrete controls have recorded results on the fully applied Settings Mint snapshot. The symbolic rejection attempt timed out after 300 seconds and remains unresolved. |

From `formal/`, run `lake build +Formal.Universal.Properties.Tests.Generalisation` for the structural checks. The [two-action fixture](Tests/TwoActions/README.md) exercises UP-000 and UP-004 separately on Allow and Deny. Lean and Blaster checked the compiled program at each tag. The fixture harness selects the action from its saved schema.

The acceptance and rejection pilots on TxM-010 and TxM-011 share a datum/redeemer encoding. Their model-validity checks leave ledger reachability, a 1 ADA floor at every output and printing a replayable transaction open. Only a selected action's results describe that action. Protocol-supplied correspondences, caps and payment obligations need independent justification for the validator under review.

A checked equivalence preserves the corresponding statement and its premises. Applicability for a new family requires its own witness. The individual validation records identify the target program, model, fuel, expected controls and solver trust for historical validator observations.
