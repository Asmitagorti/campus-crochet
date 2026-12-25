# Custom Orders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the maker private fixed-price custom checkout and an admin-published public gallery of finished custom work.

**Architecture:** Instagram handles discussion. Supabase stores private offers, private order links, and public gallery entries. A customer-specific server endpoint creates a Razorpay order from the saved price; existing payment verification, order tracking, and email delivery handle the result.

**Tech Stack:** Next.js 16 App Router, React 19, Supabase, Razorpay, Resend, TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-25-custom-orders-design.md`

## Global Constraints

- Only the designated admin with an unlocked portal can create, change, withdraw, or publish.
- A private offer is readable and payable only by its matching Google email; a forwarded URL grants no access.
- Gallery entries are manually published, may be entered for older work, and never reveal private quote data.
- The quote amount comes from Supabase, never the browser. Existing payment verification and single confirmation email remain in use.
- The database migration is prepared locally and run by the owner in Supabase SQL Editor.

## Review Focus

- A forwarded offer URL opened under another Google account must not show offer details or allow payment.
- A second checkout attempt after an abandoned Razorpay window must not create a second captured order.
- Changing a browser amount must not change the Razorpay order amount.
- Publishing a gallery item must not expose a customer's reference, address, or price.
- A custom order confirmation must show its agreed timeline, rather than the standard delivery promise.

---

### Task 1: Database and private quote rules

**Files:** Create `supabase/migrations/20261225_custom_orders.sql`; create `lib/custom-orders.ts`; test `tests/custom-orders.test.ts`.

**Interfaces:** `CustomOffer`, `CustomGalleryEntry`, `parseCustomOfferInput`, `parseGalleryInput`; service-only SQL functions for creating/updating offers and beginning payment, plus a single-active-order constraint.

- [ ] Write validation tests for email, amounts, gallery URLs, and visibility rules; run and see failures.
- [ ] Implement parsers and SQL migration for private products, offers, gallery, and order linking; rerun tests.
- [ ] Verify SQL privileges and payment state transitions by inspection and a database smoke check after migration.

### Task 2: Public Custom Orders section

**Files:** Create `app/custom-orders/page.tsx`, `components/custom-orders-page.tsx`, `app/api/custom-orders/route.ts`; modify `components/site-shell.tsx`, styles.

**Interfaces:** Public API returns published gallery entries only. Page links to @campuscrochett and shows showcase cards.

- [ ] Test unpublished entries stay private, including manually added older work.
- [ ] Implement the gallery and primary navigation entry; run typecheck and build.

### Task 3: Admin offers and gallery

**Files:** Create `components/studio-custom-orders.tsx`, `app/api/admin/custom-orders/route.ts`; modify `components/studio-page.tsx`, `app/api/admin/route.ts`, admin upload flow.

**Interfaces:** Admin saves/withdraws private offers and saves/publishes/hides gallery entries; completed offers can seed a gallery draft.

- [ ] Test non-admin rejection, stale edits, gallery consent requirement, and offer owner binding.
- [ ] Implement admin controls and upload reuse; run tests and typecheck.

### Task 4: Private checkout and order pipeline

**Files:** Create `app/custom-orders/offer/[id]/page.tsx`, `components/custom-offer-checkout.tsx`, `app/api/custom-orders/offer/[id]/route.ts`, `app/api/custom-orders/offer/[id]/checkout/route.ts`; modify order mapping and email template handling.

**Interfaces:** Offer lookup requires matching Google email. Checkout validates the existing Indian address form, creates an order from the saved offer price, and returns the normal Razorpay checkout fields.

- [ ] Test wrong account, forged price, idempotent retry, cancellation/retry, captured payment, and custom timeline email.
- [ ] Implement private checkout using existing payment verification/status routes; run full test suite and build.

### Task 5: Release check

**Files:** Update privacy and operational documentation if needed.

- [ ] Run `npm test`, `npm run typecheck`, and `npm run build`.
- [ ] After the owner runs the migration, test a manual gallery entry and a test-mode private offer end to end before enabling live private offers.
