# InvoiceIQ • PS-1 Finance • Phase 1 implementation brief

**Decision owner** — Accounts payable analyst at Harbor Retail Pvt Ltd. The analyst needs to know whether an invoice matches an authorized purchase, what evidence supports the decision and what to do if it fails.

**Build target** — The published [InvoiceIQ demo](https://invoiceiq-ap-demo.ramsrivastava-cse.chatgpt.site/) uses the nested Git repository `invoiceiq-demo`. Edit its `dist/index.html`, `style.css`, `ui.js`, `process.js`, `data.json` and sample PDFs. Keep this brief outside the public directory. The Python app at the workspace root is a separate desktop version. Use the existing Sites project and URL for release.

The candidate guide, pages 2–3, asks for a runnable PDF-to-decision process, visible execution, a history dashboard, 2–4 meaningful edge cases and a candidate-narrated video of at most five minutes. The thresholds, approval policy and features below are design decisions for the demo.

## 1. Scope and assumptions

- Accept one invoice per PDF, digital or scanned, up to 10 MB and eight pages. Use synthetic procurement data. Support positive INR purchases, whole unit quantities, one PO per invoice and several invoices per PO. Review credit notes, discounts that cannot be allocated, foreign currencies, mixed tax rates and documents containing multiple invoices.
- Approval consumes PO capacity in the demo. It never initiates payment. This is two-way matching. Receipt confirmation, mailbox ingestion, ERP synchronization and actual payment are outside this release.
- Keep browser-side PDF.js, Tesseract OCR and IndexedDB. Invoice files, decisions and review notes are local to the browser profile and origin. Each new reviewer starts with the same synthetic history. Explain this on the upload screen. Describe extraction accurately as PDF text, OCR and field parsing. A paid LLM integration is optional.
- Use stable vendor, PO and line IDs. Add PO status, currency, authorized gross amount and line arrays to the current four orders. All four existing POs start open in INR. Meridian Goods is unapproved. Migrate existing browser records without losing original PDFs or double-counting decisions. If old line allocations cannot be established, flag the affected order for reconciliation.

## 2. Business rules

| ID | Check | Required behavior |
|---|---|---|
| R01 | File | Check size, PDF signature, readability, encryption and page count. Show a recoverable processing error for invalid or locked input. If a readable scan yields incomplete text, keep the PDF for review. A technical failure may be retried without consuming the PO. |
| R02 | Evidence | Capture vendor, invoice ID, invoice date, PO reference if present, currency, all line descriptions, quantities, unit prices, amounts, subtotal, tax and gross total. Retain raw text or source snippet, page and any normalization or derivation. Show missing values as unknown. Preserve zero tax. |
| R03 | Extraction | Use text extraction per page, with OCR for image-only pages or incomplete text layers. Support alternate labels, Indian and international number grouping, ISO dates and spelled month dates. Flag ambiguous numeric dates, conflicting totals, invalid dates and future dates. For scans, flag critical OCR tokens below 85/100 or unavailable confidence for confirmation. Show actual OCR scores only. A page average alone cannot establish field reliability. |
| R04 | Vendor | Match an approved vendor by unique master ID, verified tax ID when present, or exact normalized supplier name/approved alias. Ignore buyer and ship-to names. Conflicting identifiers, multiple candidates, unknown or disabled vendors require review. Fuzzy matches may be suggestions only. |
| R05 | Duplicate | Compare against prior approved invoices using vendor ID and invoice ID. Normalize case, whitespace and separators while preserving leading zeroes. A confirmed duplicate also requires reliable matching date, currency, total and PO, with no conflicting evidence. Show the original run. Conflicts, uncertain identifiers or an existing unresolved invoice with the same key require review. Exclude the current record during revalidation. |
| R06 | PO | Require a unique open PO with matching vendor and currency. For a missing reference, list candidates from the same vendor and currency with item, amount and balance evidence. Require explicit selection even for a single suggestion. Never silently replace an explicit mismatched PO. Show exhausted candidates as unavailable with the reason. |
| R07 | Lines | Map each line by item code or a unique normalized description or approved alias. Aggregate repeated items before checking quantities. Compare invoiced quantity to authorized quantity less prior approved units. Every billed line must be accounted for. Support unambiguous bundles only when a defined mapping reconciles every component. Route unknown bundles and ambiguous mappings to review. |
| R08 | Arithmetic | Use integer paise and round half up. Check quantity × unit price against each printed line amount, line sums against subtotal and subtotal + tax against total. Allow up to ₹0.01 rounding difference per comparison. Reject ambiguous separators for automated calculation. Missing supporting amounts can be derived only when uniquely determined and labeled as calculated. Require an explicit invoice total. |
| R09 | Tax | Compare on a consistent basis. For separate tax, compare the declared tax to round(subtotal × PO rate). For explicitly tax-inclusive prices with a matching single rate, derive net = round(gross ÷ (1 + rate)), tax = gross − net. Compare net prices to the PO. Never add tax twice. Review incompatible rates, ambiguous inclusion or an unexplained discrepancy over ₹0.01. |
| R10 | Price variance | Expected net = sum of billed quantities × authorized net unit prices. Sum the absolute net differences per matched PO line before comparing to the limit. Positive and negative discrepancies cannot offset. Allow up to the smaller of 2% of expected net and ₹500 per invoice, inclusive. This applies only to price differences after arithmetic reconciles. Show both actual variance and limit. |
| R11 | Remaining capacity | Available gross = authorized PO gross − gross of prior approved invoices. Check gross and each remaining quantity independently. Neither limit can be exceeded, even by ₹0.01 or one unit. Review and rejected records consume zero. Show original, used, available, requested and excess or remaining. |
| R12 | Commit | Recheck duplicates, open reviews and capacity against the latest records inside a single serialized write across tabs, including manual decisions. Save the decision, allocations and audit event together. A retry must not create a second approval. Preserve the original input, rule version, timestamps, prior decisions, reasons and changes. |

**Why these thresholds** — The percentage allows small pricing changes on partial deliveries. The rupee cap constrains larger orders. The absolute PO limits protect the authorized amount and quantity. The OCR threshold is a demo routing assumption, not a measured accuracy claim. Use policy version 1.0 and display thresholds as read-only.

## 3. Decision matrix

Evaluate in this order. Show all applicable secondary findings. Mark dependent checks as skipped with a reason when evidence is unavailable.

| Priority | Condition | Result | Analyst action |
|---|---|---|---|
| 1 | Input cannot be processed or storage fails | Processing error | Explain the failure and offer retry or replacement. Exclude from invoice decision metrics. |
| 2 | Confirmed duplicate under R05 | Rejected | Link to original approval. Suppress misleading balance failures caused by that original. |
| 3 | Unreliable identity, conflicting duplicate, uncertain extraction, incomplete mandatory evidence or unsupported transaction | Review | Highlight exact fields and ask for confirmation or a corrected invoice. |
| 4 | Vendor or PO invalid, missing, closed or ambiguous | Review | Verify supplier, select an eligible PO with evidence or escalate to procurement. |
| 5 | Quantity or gross exceeds remaining authorization | Review | Show excess and request corrected billing or revised authorization. |
| 6 | Arithmetic, tax, line mapping or price variance fails | Review | Show actual and expected values, rule and required correction. |
| 7 | All applicable checks pass | Approved | Record allocation once and show the updated PO balance. |

**Review resolution** — Let the analyst inspect the PDF, confirm or correct extracted fields, select a PO and enter a mandatory reason. Preserve before/after values. Revalidate on a draft, then require an explicit confirmation to approve a corrected invoice. Recheck at save. Keep unresolved cases in review. Allow manual rejection with a reason. Never allow a reviewer to bypass an unresolved control or edit procurement authorization. Keep the review and its resolution on one invoice record, with a separate event history. Distinguish automated approval from approval after review.

## 4. Demo fixtures and expected outcomes

Seed exactly once with approved Northline Office INV-3099, dated 10 May 2026, seven chairs at ₹10,000 against PO-1051. This leaves three units and ₹30,000. Label the seed as historical. Each case below starts from this baseline. Do not branch on file names, sample IDs or scenario labels.

| Scenario | Input and expected evidence | Decision and effect |
|---|---|---|
| Happy path | Apex Systems INV-2048, PO-1042, 12 × ₹5,000 cloud hosting, zero tax | **Approved** for ₹60,000. Zero balance and units. Re-uploading the same PDF rejects the duplicate. |
| 1. Split-order overbilling | Northline INV-3104, PO-1051, four chairs at ₹10,000. Original ₹1,00,000, used ₹70,000, requested ₹40,000 | **Review**. Excess ₹10,000 and one chair. Balance stays ₹30,000. |
| 2. Duplicate in a new format | Scanned copy of INV-3099 with the same reliable identifying fields as the digital seed | **Rejected** as duplicate. Show OCR evidence and original approval. Balance stays ₹30,000. If OCR is unreliable, require confirmation before rejecting. |
| 3. Two plausible POs | Cascade Labs INV-4091, no PO reference, one support plan at ₹1,00,000 plus 18% tax. PO-1060 and PO-1061 both fit | **Review**. Show both choices without preselection. For the demo, buyer confirmation identifies PO-1060. Record that reason, revalidate and confirm approval. Only PO-1060 is consumed. |
| 4. Embedded tax | Cascade Labs INV-4092, PO-1061, one support plan at ₹1,18,000 explicitly inclusive of 18% tax | **Approved**. Derive ₹1,00,000 net and ₹18,000 tax. Gross remaining ₹0. Explain the calculation. |

**Fixture correction** — The current “Tax included” PDF prints net and tax separately. Replace it with a genuinely inclusive layout and retain the original as a separate-tax regression test. Use at least three visibly different layouts, with one raster scan. Keep sample payloads identical to the files available for manual download and upload. Use neutral selector labels such as supplier and invoice number so the result is discovered during processing.

**Run order** — Use a fresh demo workspace. Run the happy path, overbilling, duplicate, missing PO, then inclusive tax. Resolve the missing PO to PO-1060 only after demonstrating the two candidates. Offer a separate fresh demo workspace for rehearsals, preserving existing user uploads. The earlier approval of PO-1061 would otherwise remove one candidate.

## 5. Website requirements and acceptance criteria

| Priority | Surface | What the reviewer must be able to do |
|---|---|---|
| P0 | Dashboard | Start a new invoice, search by invoice/vendor/PO, filter by decision, inspect prior evidence and open review items. Show distinct processed invoices, approved, pending review and rejected counts. Distinguish the historical seed. Show vendor, invoice, PO, amount with actual currency, time, status and primary reason. |
| P0 | Upload | Drag or browse a PDF, download a sample or select one. Explain supported limits, local storage and sample procurement data. Prevent accidental double submits and display actionable file errors. |
| P0 | Live execution | Display real stages for reading, extraction, validation, supplier, duplicate, PO, lines, tax, balance and decision. Show pending, running, passed, flagged, blocked or skipped as appropriate. Preserve the timeline after completion. Use actual timestamps and evidence. Never show a green tick for a failed rule. Avoid fake delays. |
| P0 | Decision detail | Lead with outcome, reason and next action. Show PDF alongside extracted fields on desktop, with a mobile toggle. Show invoice, PO, difference and result for each line and totals. Include tax basis, price limit, cumulative usage, source evidence, candidate POs, original duplicate and rule history where relevant. |
| P0 | Review queue | Open it from the dashboard, correct or confirm evidence, enter reason, preview revalidation, approve when eligible or reject. Update counts, PO balances and audit trail immediately. |
| P0 | Purchase orders | Show original, consumed and available amounts and quantities, status, vendor, currency, tax basis and links to allocations. Show approved vendor status and the rules in context. |
| P1 | Additional insights | If time remains, show approved INR value, auto-approval rate, confirmed duplicate value, median processing time and exception breakdown. Use real results, exclude seeds and errors, separate currencies, and avoid counting repeat submissions as additional savings. |
| P1 | Navigation | Add dedicated read-only vendor and policy views if the core workflow is complete. Keep keyboard focus, readable status labels, narrow-screen layouts and accessible dialog controls throughout. |

## 6. Release checks for Sol

1. Test the five real PDFs above in a clean browser. Before manual resolution, expect five new runs with two approvals, two reviews and one rejection. Approved value excluding the seed is ₹1,78,000. Auto-approval rate is 2/5 or 40%. After resolving PO-1060, expect three approvals, one review, one rejection and ₹2,96,000 approved. The initial auto-approval rate remains 40%.
2. Test tolerance on separate fresh runs with spare capacity. For two Apex units expected at ₹10,000, accept ₹10,200 and review ₹10,200.02. For six Apex units expected at ₹30,000, accept ₹30,499.98 and review ₹30,500.04. Construct internally consistent unit prices. For all 12 units at ₹5,001, review ₹60,012 because the PO cap wins.
3. Check a two-line PO with exact amounts, an extra unmatched line, repeated quantities above remaining units, opposing price variances, missing invoice ID, disabled vendor, wrong currency, uncertain OCR and an unreadable PDF. Unknown values must never appear as ₹0 or suggest a passed check.
4. Open the same invoice in two tabs and process concurrently. Verify one approval and one allocation. Refresh and reopen the saved result. Verify a repeated review or correction cannot reserve twice. Rehearsal workspaces must remain isolated.
5. Verify desktop and mobile layouts, all controls, PDF preview, progress history, manual resolution and storage failure recovery. Test the published URL in a clean browser after release, including the scanned duplicate. Preserve public link access. Report observed limitations.

**Implementation order** — Fix decision logic, fixtures and regression tests first. Connect the live timeline and evidence view, then review resolution and dashboard. Complete P0 checks before P1 polish. The video should show a real successful run and at least one exception, preferably split-order overbilling, with the candidate explaining the decision in under five minutes.
