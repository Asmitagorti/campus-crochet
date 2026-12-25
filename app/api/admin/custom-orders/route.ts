import { adminDatabase } from "@/lib/supabase-admin";
import { requireAdminAccess } from "@/lib/admin-access";
import { guard, errorResponse } from "@/lib/forms";
import { readJsonBody } from "@/lib/request-body";
import { parseCustomOfferInput, parseGalleryInput } from "@/lib/custom-orders";

export const runtime = "nodejs";
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export async function GET(request: Request) {
  try {
    await requireAdminAccess(request);
    const db = adminDatabase();
    const [offers, gallery, orders] = await Promise.all([
      db.from("custom_offers").select("id,customer_email,name,description,timeline,price_paise,status,revision,created_at")
        .order("created_at", { ascending: false }).limit(200),
      db.from("custom_gallery").select("id,offer_id,title,description,images,permission_confirmed,published,revision,created_at")
        .order("created_at", { ascending: false }).limit(200),
      db.from("orders").select("custom_offer_id,order_status,payment_status")
        .not("custom_offer_id", "is", null).order("ordered_at", { ascending: false }).limit(300),
    ]);
    if (offers.error) throw offers.error;
    if (gallery.error) throw gallery.error;
    if (orders.error) throw orders.error;
    return Response.json({ offers: offers.data, gallery: gallery.data, orders: orders.data },
      { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return errorResponse(error, 403); }
}

export async function POST(request: Request) {
  try {
    await requireAdminAccess(request);
    await guard(request, 60);
    const body = await readJsonBody(request);
    const db = adminDatabase();
    if (body.action === "save-offer") {
      const offer = parseCustomOfferInput(body);
      const id = body.id == null ? null : String(body.id);
      if (id && !uuid.test(id)) throw Error("Invalid offer.");
      const revision = Number(body.revision || 0);
      if (!Number.isInteger(revision) || revision < 0) throw Error("Refresh this offer before saving.");
      const { data, error } = await db.rpc("shop_save_custom_offer", {
        p_id: id, p_expected: revision, p_email: offer.customerEmail, p_name: offer.name,
        p_description: offer.description, p_timeline: offer.timeline, p_price_paise: offer.pricePaise,
      });
      if (error) throw error;
      return Response.json({ id: data });
    }
    if (body.action === "withdraw-offer") {
      if (typeof body.id !== "string" || !uuid.test(body.id) || !Number.isInteger(body.revision)) throw Error("Invalid offer.");
      const { error } = await db.rpc("shop_withdraw_custom_offer", { p_id: body.id, p_expected: body.revision });
      if (error) throw error;
      return Response.json({ saved: true });
    }
    if (body.action === "save-gallery") {
      const entry = parseGalleryInput(body);
      const id = body.id == null ? null : String(body.id);
      const offerId = body.offerId == null || body.offerId === "" ? null : String(body.offerId);
      if ((id && !uuid.test(id)) || (offerId && !uuid.test(offerId))) throw Error("Invalid gallery item.");
      if (entry.published && offerId) {
        const { data, error } = await db.from("orders").select("order_status,payment_status")
          .eq("custom_offer_id", offerId).eq("payment_status", "captured").maybeSingle();
        if (error) throw error;
        if (!data || !["completed", "dispatched", "collected"].includes(data.order_status))
          throw Error("Finish the paid custom order before publishing its photos.");
      }
      const fields = { offer_id: offerId, title: entry.title, description: entry.description,
        images: entry.images, permission_confirmed: entry.permissionConfirmed, published: entry.published,
        updated_at: new Date().toISOString() };
      if (!id) {
        const { data, error } = await db.from("custom_gallery").insert(fields).select("id").single();
        if (error) throw error;
        return Response.json({ id: data.id });
      }
      if (!Number.isInteger(body.revision) || body.revision < 1) throw Error("Refresh this gallery item before saving.");
      const { data, error } = await db.from("custom_gallery")
        .update({ ...fields, revision: body.revision + 1 }).eq("id", id).eq("revision", body.revision)
        .select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw Error("This gallery item changed. Refresh before saving.");
      return Response.json({ id: data.id });
    }
    if (body.action === "create-shop-draft") {
      const galleryId = String(body.galleryId || "");
      if (!uuid.test(galleryId) || !Number.isInteger(body.price) || body.price < 1 || body.price > 100000)
        throw Error("Choose a gallery piece and enter its regular shop price.");
      const { data: piece, error: pieceError } = await db.from("custom_gallery")
        .select("id,title,description,images,permission_confirmed,published")
        .eq("id", galleryId).maybeSingle();
      if (pieceError) throw pieceError;
      if (!piece?.permission_confirmed || !piece.published || !Array.isArray(piece.images) || !piece.images.length)
        throw Error("Publish the finished gallery piece before adding it to the shop draft.");
      const slug = `custom-creation-${galleryId.replaceAll("-", "")}`;
      const data = { name: piece.title, description: `${piece.description}\n\nHandmade to order.`,
        note: "A custom creation, now available to order.", category: "Custom Creations",
        categories: ["Custom Creations"], price: body.price, discountPrice: null,
        packedWeightGrams: null, active: false, details: [], colors: [], colorOptions: [],
        gallery: piece.images, stock: null };
      const { error } = await db.from("shop_product_drafts").insert({ slug, data });
      if (error) {
        if (error.code === "23505") throw Error("This piece already has a shop draft. Open Products to edit it.");
        throw error;
      }
      return Response.json({ saved: true, slug });
    }
    throw Error("Choose a custom-order action.");
  } catch (error) { return errorResponse(error); }
}
