# Payment exception runbook

Written for: the Samarth Admin and Finance, when an order or refund needs a decision.

**Principles (D-101, D-114):**
- An order becomes paid **only** through a signature-verified gateway webhook.
- **Nothing is refunded automatically.**
- Every resolution needs a note and is audited; the original exception stays in the history.

Payments are in **Razorpay test mode** until live mode is approved. In test mode no real money moves,
but run this process exactly as you would live.

## Where to look

- Admin → **Orders** → exceptions filter: every order needing a decision.
- Admin → **Refunds**: requested, processing and failed refunds.
- Razorpay Dashboard: payments, refunds and webhook delivery attempts. Search by our order number,
  which is in the gateway order notes.

## Exceptions

| Exception | What happened | What to do |
|---|---|---|
| `webhook_delayed` | Checkout finished but no webhook arrived within 30 minutes | Usually fixes itself: the `payments` reconciliation task asks Razorpay every minute and completes the order if the payment was captured. If it is still flagged after an hour, check Razorpay's webhook log for failed deliveries and redeliver from there. If Razorpay shows no capture, **Resolve** with the note "not paid". |
| `paid_unfulfilled` | Paid, but the job could not be published (already live, removed, or no longer complete) | Find out why (order page → job). If the job can now be published, **Retry fulfilment**. If not, agree with the employer: fix the job and retry, or refund. |
| `late_payment` | The payment arrived after the order expired (30 minutes, D-52) | If the job is still publishable, **Retry fulfilment**. Otherwise refund. |
| `amount_mismatch` | The amount captured differs from the order | Do not fulfil. Check Razorpay. Refund the captured amount and ask the employer to pay again. Tell the engineer, since this should never happen. |
| `duplicate_payment` | A second, different payment for an already-paid order | Refund the duplicate (full amount). Never refund the first payment by mistake: check the payment ids. |

## Refunds

1. **Request:** Admin → Orders → order → **Request refund**. Give the amount (up to what was paid),
   the reason, and whether to take back unused credits. Follow the refund policy (D-33). Refunding
   never unpublishes a job automatically (D-114); suspend or close it separately if the policy says
   so.
2. **Approve:** Admin → Refunds → **Approve** or **Reject** (note required). Only on approval does
   the server ask Razorpay to refund.
3. **Result:**
   - `processed`: the order becomes refunded or partially refunded, and credits are taken back.
   - `pending`: waits for the webhook, or for the `refunds` task to check Razorpay after 15 minutes.
   - `failed`: the order returns to its previous state and the Admin is notified. Read the reason
     in Razorpay, then **Retry** with a note, or tell the employer and pay them another way (record
     it in a note).
4. **Refund mismatch alert:** a refund webhook whose amount or gateway id does not match ours is
   refused and raises an Admin notification. Check in Razorpay and tell the engineer.

## Talking to the employer

- Tell them the refund was started and that banks usually take 5–7 working days (confirm the exact
  wording with Finance and the published policy).
- Never ask for card or bank details by email or phone. Refunds go back to the original payment
  method through Razorpay.

## Month end (Finance)

- Compare paid orders and refunds in the admin console with the Razorpay settlement report for the
  month. Each gateway payment id should match exactly one order.
- Any difference becomes an exception investigation with the engineer.
