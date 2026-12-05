# Pricing and GST (provisional)

Written for: the product owner and Finance, to approve or change before launch (D-07).

**Status: PROVISIONAL.** These are the brief's prices as configured in the development reference
data. No price has been approved for production, and no GST registration details exist in the
system.

## Packages

| Package | Code | Price (excl. GST) | GST 18% | Total payable | What the employer gets |
|---|---|---|---|---|---|
| Standard job post | `standard_post` | ₹399.00 | ₹71.82 | **₹470.82** | One job, live 30 days |
| Featured add-on | `featured_7d` | ₹199.00 | ₹35.82 | **₹234.82** | Top of matching searches for 7 days; no guarantee of applications |
| 5-post bundle | `bundle_5` | ₹1,499.00 | ₹269.82 | **₹1,768.82** | 5 post credits, valid 180 days; each post live 30 days (₹299.80 per post before GST) |
| Standard + featured (one checkout) | — | ₹598.00 | ₹107.64 | **₹705.64** | |
| Candidate database | `candidate_database` | — | — | — | "Coming soon"; the database forbids selling it in the MVP |

**How the system calculates GST:**
- GST is computed once per order on the subtotal, rounded half-up to the nearest paisa, in the database (`create_checkout`). The browser never computes amounts.
- Each package stores its own `tax_mode` (`exclusive` today) and `tax_rate_bps` (1800), editable in Admin → Packages. One order cannot mix tax modes.

**If Finance chooses GST-inclusive prices** (`tax_mode = inclusive`): ₹399 would contain ₹60.86 GST
(₹338.14 before tax), and the employer pays ₹399.00. Prices and labels follow the package setting;
no release is needed.

## Not in the MVP

Free first post, promo codes, discounts and subscription plans are out of scope (decision log §3).

## Decisions needed (from `BUSINESS_AND_LEGAL_INPUTS_REQUIRED.md`)

1. Approve the prices above, or give new ones.
2. GST-exclusive (as built) or inclusive display.
3. GST registration: GSTIN, legal name, address, SAC code, invoice series. Until then the system
   issues a **payment receipt**, which is not a GST tax invoice.
4. Bundle credits: expire after 180 days (enforcement is off: `credits.expiry_policy`)?
   Transferable? Refundable when unused?
5. Unpaid orders expire after 30 minutes (`order.expiry_minutes`): confirm.
