import { adminDatabase, requireUser } from "@/lib/supabase-admin";
import { canAccessOffer } from "@/lib/custom-orders";
import { requireShoppingMode } from "@/lib/site-mode";
import { razorpayKeys } from "@/lib/razorpay";
import { errorResponse } from "@/lib/forms";

export const runtime = "nodejs";
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireShoppingMode();
    const user = await requireUser(request);
    const { id } = await params;
    if (!uuid.test(id)) throw Error("Private offer not found.");
    const db = adminDatabase();
    const { data: offer, error } = await db.from("custom_offers")
      .select("id,customer_email,name,description,timeline,price_paise,status")
      .eq("id", id).maybeSingle();
    if (error) throw error;
    if (!offer || !canAccessOffer(offer.customer_email, user.email) || offer.status === "withdrawn")
      throw Error("Private offer not found for this Google account.");
    const { data: pending, error: pendingError } = await db.from("orders")
      .select("order_id,checkout_key,razorpay_order_id,total_price,user_id")
      .eq("custom_offer_id", id).eq("payment_status", "pending")
      .maybeSingle();
    if (pendingError) throw pendingError;
    const key = pending?.razorpay_order_id ? razorpayKeys().id : null;
    return Response.json({ offer: {
      id: offer.id, name: offer.name, description: offer.description, timeline: offer.timeline,
      pricePaise: offer.price_paise, status: offer.status,
    }, attempt: pending?.razorpay_order_id && pending.user_id === user.uid ? {
      id: pending.order_id, token: pending.checkout_key, orderId: pending.razorpay_order_id,
      amount: Math.round(Number(pending.total_price) * 100), currency: "INR", key,
    } : null, preparing: !!pending && !pending.razorpay_order_id },
    { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return errorResponse(error, 404); }
}
