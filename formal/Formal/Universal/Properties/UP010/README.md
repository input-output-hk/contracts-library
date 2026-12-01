# UP-010 payment obligations

When a protocol permits pooled payments, one payment of 20 can satisfy two
inputs that each require 10 units of the same asset at the same recipient.
Paying 10 at that recipient and 10 in change still leaves 10 units due.

The [statement](Definition.lean) takes a protocol-supplied function that lists
the payments due for each resolved spending input in the selected action
family. An empty list means that input owes nothing. For every eligible
accepted context, it sums amounts owed and paid by full recipient address,
policy and token name. Multiple outputs may jointly fund a group. Eligibility
requires the supplied validity predicate and distinct input references.
Applicability requires two eligible batches from the same action family.
One is accepted and fully funds its obligations, including a payment group
shared by two inputs. The other underpays a group shared by two inputs.
Either evaluator outcome is allowed for the underpaid batch.

The caller must justify its obligation function independently of the outputs
and validator result, and supply the relevant validity and acceptance predicates.
The same resolved input can owe different amounts under different redeemers.
Select the intent mapping for the action before checking that family.
The rule suits payments for which any output value at the same address counts.
Per-order output indices, datum constraints and continuing state need their
own specifications.

The [Lean controls](Tests/Payments.lean) check shared and split payments,
underpayment, address and asset separation, and both applicability witnesses.
They exclude families where the only shortfall concerns an unshared payment.
Two balanced examples satisfy the pinned ledger model's context-validity check.
The results concern the payment specification. A compiled-validator verdict
requires a justified model, an applicability witness and a separate execution
proof for that program.

From `formal/`, run `lake build +Formal.Universal.Properties.UP010.Tests.Payments`.
The [standalone vesting checks](../../Standalone/LinearVesting/UP010.md) retain
the earlier rule, which tests rejection after combining spends or acceptance
after redirecting outputs. Its original evaluator results apply to that rule.
