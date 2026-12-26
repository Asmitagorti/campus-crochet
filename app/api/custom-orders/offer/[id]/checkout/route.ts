import { createHash, randomUUID } from "node:crypto";
import { adminDatabase, requireUser } from "@/lib/supabase-admin";
import { canAccessOffer } from "@/lib/custom-orders";
import { parseCheckoutCustomer } from "@/lib/checkout-validation";
import { orderById, orderByKey, claimGateway, attachProvider } from "@/lib/order-store";
import { gateway, razorpayKeys } from "@/lib/razorpay";
import { requireShoppingMode } from "@/lib/site-mode";
import { launchReadiness } from "@/lib/launch-readiness";
import { saveCheckoutDetails } from "@/lib/saved-checkout";
import { guard, text, errorResponse } from "@/lib/forms";
import { readJsonBody } from "@/lib/request-body";
import type { OrderRow } from "@/lib/order-row";
import { parseCustomGiftPersonalization } from "@/lib/personalization";

export const runtime = "nodejs";
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await guard(request);
    await requireShoppingMode();
    if (!launchReadiness(process.env).ready) throw Error("Public checkout is not ready for real payments. Please contact the studio.");
    const user = await requireUser(request);
    const { id: offerId } = await params;
    if (!uuid.test(offerId)) throw Error("Private offer not found.");
    const body = await readJsonBody(request);
    if (body.website) throw Error("Unable to process request.");
    const key = text(request.headers.get("idempotency-key"), 80);
    if (!uuid.test(key)) throw Error("Please refresh checkout and try again.");
    const { data: offer, error } = await adminDatabase().from("custom_offers")
      .select("id,product_id,customer_email,name,timeline,price_paise,status")
      .eq("id", offerId).maybeSingle();
    if (error) throw error;
    if (!offer || !canAccessOffer(offer.customer_email, user.email) || offer.status === "withdrawn")
      throw Error("Private offer not found for this Google account.");
    if (!Number.isSafeInteger(body.expectedAmount) || body.expectedAmount !== offer.price_paise)
      throw Error("The custom price changed. Refresh before paying.");
    const { data: product, error: productError } = await adminDatabase().from("products")
      .select("slug").eq("product_id", offer.product_id).single();
    if (productError) throw productError;
    if (!product?.slug) throw Error("This custom piece is unavailable. Please contact the studio.");
    const personalizations = { [product.slug]: [parseCustomGiftPersonalization(body.personalization)] };
    const customer = { ...parseCheckoutCustomer(body, user.email), customTimeline: offer.timeline,
      customOfferId: offerId, directBuy: true, personalizations };
    const fingerprint = createHash("sha256").update(JSON.stringify({ customer, offerId })).digest("hex");
    razorpayKeys();
    let row = await orderByKey(key);
    if (row) {
      if (row.userId !== user.uid || row.customOfferId !== offerId || row.fingerprint !== fingerprint)
        throw Error("This payment attempt belongs to another order or has changed.");
      if (row.status === "paid") return Response.json({ paid: true, id: row.id, token: row.token });
      if (row.status !== "pending") throw Error("This attempt ended. Start a fresh checkout.");
      if (row.provider_id) return Response.json(checkoutData(row));
    } else {
      const { data, error: createError } = await adminDatabase().rpc("shop_begin_custom_order", {
        p_offer: offerId, p_user: user.uid, p_key: key, p_customer: customer,
        p_fingerprint: fingerprint, p_expected_paise: offer.price_paise,
      });
      if (createError) throw createError;
      row = await orderById(String(data));
      if (!row || row.customOfferId !== offerId) throw Error("Custom order could not be loaded.");
    }
    if (body.saveDetails === true) await saveCheckoutDetails(user.uid, customer);
    const claim = randomUUID();
    await claimGateway(row.id, claim);
    await requireShoppingMode();
    const provider = await gateway<{ id: string; amount: number; currency: string }>("orders", {
      method: "POST", body: JSON.stringify({ amount: row.amount, currency: "INR", receipt: row.id,
        notes: { campus_order: row.receipt, custom_offer: offerId } }),
    });
    if (provider.amount !== row.amount || provider.currency !== "INR") throw Error("Payment amount mismatch.");
    await attachProvider(row.id, claim, provider.id);
    await requireShoppingMode();
    row = await orderById(row.id);
    if (!row) throw Error("Custom order could not be loaded.");
    return Response.json(checkoutData(row), { status: 201 });
  } catch (error) { return errorResponse(error); }
}

function checkoutData(row: OrderRow) {
  const { id } = razorpayKeys();
  return { id: row.id, token: row.token, orderId: row.provider_id, amount: row.amount,
    currency: "INR", key: id, testMode: id.startsWith("rzp_test_") };
}
