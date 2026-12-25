import test from "node:test";
import assert from "node:assert/strict";
import { parseCustomOfferInput, parseGalleryInput, canAccessOffer } from "../lib/custom-orders";
import { composeOrderEmail, defaultCustomOrderEmailTemplate } from "../lib/order-email";
import { afterGoogleDestination } from "../lib/auth-redirect";

test("custom offer keeps a server-controlled whole-rupee price and account email", () => {
  const offer = parseCustomOfferInput({ email: " Asha@Example.com ", name: "Blue crochet bag",
    description: "A blue crochet bag with a short handle", timeline: "3 weeks after payment", price: 950 });
  assert.equal(offer.customerEmail, "asha@example.com");
  assert.equal(offer.pricePaise, 95000);
  assert.equal(canAccessOffer(offer.customerEmail, "ASHA@example.com"), true);
  assert.equal(canAccessOffer(offer.customerEmail, "someone@example.com"), false);
  assert.throws(() => parseCustomOfferInput({ email: offer.customerEmail, name: offer.name,
    description: offer.description, timeline: offer.timeline, price: 0 }), /price/i);
});

test("Google returns only to a well-formed private offer path", () => {
  const path = "/custom-orders/offer/8f213e3e-5de7-428b-b9b4-673da29dbdd2";
  assert.equal(afterGoogleDestination(path, false), path);
  assert.equal(afterGoogleDestination(`${path}?next=https://evil.example`, false), null);
});

test("custom confirmation uses the agreed making time and no standard promise", () => {
  const mail = composeOrderEmail({ id: "CC-1", registeredEmail: "asha@example.com", name: "Asha",
    address: "Kolkata", items: [{ name: "Blue crochet bag", quantity: 1, price: 950 }],
    totalPaise: 95000, customTimeline: "3 weeks after payment" }, defaultCustomOrderEmailTemplate);
  assert.match(mail.text, /3 weeks after payment/);
  assert.doesNotMatch(mail.text, /1–2 weeks/);
  assert.match(mail.html, /<strong>Blue crochet bag<\/strong>/);
});

test("public gallery requires finished Supabase photos and permission", () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://sample.supabase.co";
  const photo = "https://sample.supabase.co/storage/v1/object/public/product_images/custom/finished.jpg";
  const entry = parseGalleryInput({ title: "Blue crochet bag", description: "Made with a short handle",
    images: [photo], permissionConfirmed: true, published: true });
  assert.deepEqual(entry.images, [photo]);
  assert.throws(() => parseGalleryInput({ ...entry, permissionConfirmed: false }), /permission/i);
  assert.throws(() => parseGalleryInput({ ...entry, images: ["https://other.example/photo.jpg"] }), /photo/i);
});
