# Custom orders design

## Intent

Customers discuss one-off crochet requests with the maker through Instagram DMs. The maker creates a private, fixed-price website offer for the agreed work. The customer pays on Campus Crochet and receives the existing order tracking and one automated confirmation email. The maker can separately publish finished work in a public Custom Orders gallery and add older work manually.

## Boundaries

- The Custom Orders page appears in the shop navigation and presents a gallery plus a link to @campuscrochett on Instagram.
- Public gallery entries are selected and published by the admin; they show the maker's finished photos, not customer references, identities, or quote prices. They are not purchasable.
- A private offer records the agreed item, customer Google email, fixed total, and estimated timeline. Only that account may view and pay it. Offer details are immutable while a payment is active or after payment; an unpaid offer can be withdrawn.
- Paying a private offer creates a normal Razorpay-backed order, with server-derived amount, verified capture, account tracking, admin order details, and exactly one automatic confirmation. The custom timeline replaces the generic timeline in that email.
- The admin can later create a regular product draft from a repeatable design; publishing that draft uses the existing shop review flow. A customer-specific quote never becomes a public product automatically.
- The admin manually confirms permission before featuring a customer's finished piece. Existing pieces can be added without an offer link.

## Approaches

- Instagram DM plus private website offer: chosen; matches the maker's communication preference, with no conversation emails.
- Website message inbox: rejected; it would require notifications and duplicate the DM conversation.
- Public custom product for each buyer: rejected; it would reveal a one-off quote and allow the wrong customer to purchase.

## Implementation notes

Use Supabase for offers and gallery, store finished gallery photos in the existing admin-only Supabase image upload flow, and keep payment and email verification in the established Razorpay and Resend pipeline. The migration will be run manually in Supabase SQL Editor before deploying the updated code.
