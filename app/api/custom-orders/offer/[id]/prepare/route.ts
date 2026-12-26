import { randomUUID } from "node:crypto";
import { adminDatabase, requireUser } from "@/lib/supabase-admin";
import { canAccessOffer } from "@/lib/custom-orders";
import { orderById, claimGateway, attachProvider } from "@/lib/order-store";
import { gateway, razorpayKeys } from "@/lib/razorpay";
import { requireShoppingMode } from "@/lib/site-mode";
import { launchReadiness } from "@/lib/launch-readiness";
import { guard, errorResponse } from "@/lib/forms";
import { readJsonBody } from "@/lib/request-body";

export const runtime = "nodejs";
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await guard(request);
    await requireShoppingMode();
    if (!launchReadiness(process.env).ready) throw Error("Public checkout is not ready for real payments. Please contact the studio.");
    const user = await requireUser(request);
    const { id: offerId } = await params;
    if (!uuid.test(offerId)) throw Error("Private offer not found.");
    const body = await readJsonBody(request);
    if (typeof body.id !== "string" || !uuid.test(body.id) || typeof body.token !== "string" || !uuid.test(body.token))
      throw Error("Payment attempt not found.");
    const { data: offer, error } = await adminDatabase().from("custom_offers")
      .select("customer_email,status").eq("id", offerId).maybeSingle();
    if (error) throw error;
    if (!offer || !canAccessOffer(offer.customer_email, user.email) || offer.status === "withdrawn")
      throw Error("Private offer not found for this Google account.");
    let row = await orderById(body.id);
    if (!row || row.customOfferId !== offerId || row.userId !== user.uid || row.token !== body.token || row.status !== "pending")
      throw Error("Payment attempt not found. Refresh this offer.");
    if (!row.provider_id) {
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
      if (!row?.provider_id) throw Error("Payment could not be prepared. Please try again.");
    }
    const { id: key } = razorpayKeys();
    return Response.json({ id: row.id, token: row.token, orderId: row.provider_id,
      amount: row.amount, currency: "INR", key });
  } catch (error) { return errorResponse(error); }
}
