"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Copy, Instagram, Plus, RefreshCw, Save, Upload } from "lucide-react";
import { useAuth } from "./auth-provider";
import { money } from "@/lib/catalog";
import { instagramHandle, instagramUrl } from "@/lib/social";

type Offer = { id: string; customer_email: string; name: string; description: string; timeline: string;
  price_paise: number; status: string; revision: number; created_at: string };
type Gallery = { id: string; offer_id: string | null; title: string; description: string; images: string[];
  permission_confirmed: boolean; published: boolean; revision: number; created_at: string };
type OrderLink = { custom_offer_id: string; order_status: string; payment_status: string };
type OfferForm = { id: string | null; revision: number; email: string; name: string; description: string; timeline: string; price: string };
type GalleryForm = { id: string | null; revision: number; offerId: string; title: string; description: string;
  images: string[]; permissionConfirmed: boolean; published: boolean };

const emptyOffer: OfferForm = { id: null, revision: 0, email: "", name: "", description: "", timeline: "", price: "" };
const emptyGallery: GalleryForm = { id: null, revision: 0, offerId: "", title: "", description: "",
  images: [], permissionConfirmed: false, published: false };
const publicSite = "https://campus-crochet.tech";

export default function StudioCustomOrders() {
  const { token } = useAuth();
  const [offers, setOffers] = useState<Offer[]>([]);
  const [gallery, setGallery] = useState<Gallery[]>([]);
  const [orders, setOrders] = useState<OrderLink[]>([]);
  const [offer, setOffer] = useState<OfferForm>(emptyOffer);
  const [piece, setPiece] = useState<GalleryForm>(emptyGallery);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draftPrices, setDraftPrices] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/custom-orders", {
        headers: { Authorization: `Bearer ${await token()}` }, cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not load custom orders.");
      setOffers(result.offers || []); setGallery(result.gallery || []); setOrders(result.orders || []);
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load custom orders."); }
    finally { setLoading(false); }
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  async function send(body: Record<string, unknown>) {
    const response = await fetch("/api/admin/custom-orders", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "Could not save custom order.");
    return result;
  }

  async function saveOffer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const result = await send({ action: "save-offer", id: offer.id, revision: offer.revision,
        email: offer.email, name: offer.name, description: offer.description,
        timeline: offer.timeline, price: Number(offer.price) });
      setOffer(emptyOffer);
      setNotice(`Private offer saved. Copy its link below and send it to the customer in Instagram DMs.`);
      await load();
      if (result.id) document.getElementById(`custom-offer-${result.id}`)?.scrollIntoView({ block: "nearest" });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the offer."); }
    finally { setBusy(false); }
  }

  async function withdraw(current: Offer) {
    if (!window.confirm(`Withdraw the unpaid offer for ${current.name}? Its link will stop working.`)) return;
    setBusy(true); setError("");
    try { await send({ action: "withdraw-offer", id: current.id, revision: current.revision });
      setNotice("Offer withdrawn."); await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not withdraw the offer."); }
    finally { setBusy(false); }
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    if (piece.images.length + files.length > 8) { setError("Choose no more than eight finished photos in total."); return; }
    setBusy(true); setError("");
    try {
      const next: string[] = [];
      for (const file of Array.from(files)) {
        const form = new FormData(); form.set("purpose", "custom"); form.set("file", file);
        const response = await fetch("/api/admin/upload", { method: "POST",
          headers: { Authorization: `Bearer ${await token()}` }, body: form });
        const result = await response.json();
        if (!response.ok) throw Error(result.error || "Photo upload failed.");
        next.push(result.url);
      }
      setPiece((previous) => ({ ...previous, images: [...previous.images, ...next] }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Photo upload failed."); }
    finally { setBusy(false); }
  }

  async function saveGallery(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      await send({ action: "save-gallery", id: piece.id, revision: piece.revision,
        offerId: piece.offerId || null, title: piece.title, description: piece.description,
        images: piece.images, permissionConfirmed: piece.permissionConfirmed, published: piece.published });
      setPiece(emptyGallery); setNotice("Gallery piece saved."); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save gallery piece."); }
    finally { setBusy(false); }
  }

  function selectOffer(current: Offer) {
    setOffer({ id: current.id, revision: current.revision, email: current.customer_email,
      name: current.name, description: current.description, timeline: current.timeline,
      price: String(current.price_paise / 100) });
    document.getElementById("custom-offer-editor")?.scrollIntoView({ behavior: "smooth" });
  }

  function selectGallery(current: Gallery) {
    setPiece({ id: current.id, revision: current.revision, offerId: current.offer_id || "",
      title: current.title, description: current.description, images: current.images,
      permissionConfirmed: current.permission_confirmed, published: current.published });
    document.getElementById("custom-gallery-editor")?.scrollIntoView({ behavior: "smooth" });
  }

  function seedFromOffer(current: Offer) {
    setPiece({ ...emptyGallery, offerId: current.id, title: current.name, description: current.description });
    document.getElementById("custom-gallery-editor")?.scrollIntoView({ behavior: "smooth" });
  }

  async function createShopDraft(entry: Gallery) {
    const price = Number(draftPrices[entry.id]);
    if (!Number.isInteger(price) || price < 1 || price > 100000) {
      setError("Enter the regular price in whole rupees for this shop product."); return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      await send({ action: "create-shop-draft", galleryId: entry.id, price });
      setNotice("Shop draft created. Open Products to review it. Customers will not see it until you activate and publish it.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not create shop draft."); }
    finally { setBusy(false); }
  }

  return <section className="studio-custom-orders">
    <div className="studio-section-heading"><div><h2>Custom orders</h2>
      <p>Talk through the design in <a href={instagramUrl} target="_blank" rel="noopener noreferrer">Instagram DMs ({instagramHandle})</a>. Create a private payment offer here, then publish photos of the finished piece separately.</p></div>
      <button className="outline-button" type="button" disabled={loading || busy} onClick={() => void load()}><RefreshCw size={15} /> Refresh</button>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="form-success" role="status">{notice}</p>}
    <div className="custom-admin-columns">
      <form id="custom-offer-editor" className="paper-form studio-editor" onSubmit={(event) => void saveOffer(event)}>
        <span className="eyebrow">Private checkout</span><h3>{offer.id ? "Edit unpaid offer" : "Create a customer offer"}</h3>
        <p className="quiet-note">Ask the customer which Google email they will use on Campus Crochet. Only that account can open and pay the offer link.</p>
        <div className="field"><label>Customer Google email *</label><input type="email" required maxLength={254} value={offer.email} onChange={(event) => setOffer({ ...offer, email: event.target.value })} /></div>
        <div className="field"><label>Item name *</label><input required minLength={3} maxLength={100} value={offer.name} onChange={(event) => setOffer({ ...offer, name: event.target.value })} placeholder="Custom crochet bag" /></div>
        <div className="field"><label>Agreed design and details *</label><textarea required minLength={10} maxLength={3000} rows={5} value={offer.description} onChange={(event) => setOffer({ ...offer, description: event.target.value })} placeholder="Size, colours, quantity and what you agreed in DMs" /></div>
        <div className="form-columns"><div className="field"><label>Final price (₹) *</label><input type="number" required min={1} max={100000} step={1} value={offer.price} onChange={(event) => setOffer({ ...offer, price: event.target.value })} /></div>
          <div className="field"><label>Agreed making time *</label><input required minLength={3} maxLength={160} value={offer.timeline} onChange={(event) => setOffer({ ...offer, timeline: event.target.value })} placeholder="For example, 3 weeks after payment" /></div></div>
        <div className="studio-email-actions"><button className="stitch-button" disabled={busy}><Save size={16} /> {busy ? "Saving…" : "Save private offer"}</button>
          {offer.id && <button type="button" className="outline-button" onClick={() => setOffer(emptyOffer)}>New offer</button>}</div>
      </form>
      <div className="paper-form studio-editor"><h3>Customer offers</h3>
        {loading && <p>Loading offers…</p>}
        {!loading && !offers.length && <p className="quiet-note">No custom offers yet.</p>}
        <div className="custom-admin-list">{offers.map((item) => {
          const order = orders.find((row) => row.custom_offer_id === item.id && row.payment_status === "captured");
          const finished = !!order && ["completed", "dispatched", "collected"].includes(order.order_status);
          const featured = gallery.some((entry) => entry.offer_id === item.id);
          return <article className="custom-admin-card" id={`custom-offer-${item.id}`} key={item.id}>
            <div><strong>{item.name}</strong><span className="status-pill">{item.status}</span></div>
            <p>{item.customer_email} · {money(item.price_paise / 100)}</p><p>Making time: {item.timeline}</p>
            {item.status !== "withdrawn" && <div className="custom-admin-actions">
              <button type="button" className="outline-button" onClick={() => void navigator.clipboard.writeText(`${publicSite}/custom-orders/offer/${item.id}`).then(() => setNotice("Private link copied. Send it only to this customer in Instagram DMs.")).catch(() => setError("Could not copy the link. Please copy the offer URL manually."))}><Copy size={14} /> Copy private link</button>
              <Link className="text-link" href={`/custom-orders/offer/${item.id}`} target="_blank">Preview</Link>
            </div>}
            {item.status !== "withdrawn" && <p className="quiet-note custom-private-url">{publicSite}/custom-orders/offer/{item.id}</p>}
            {item.status === "ready" && <div className="custom-admin-actions"><button type="button" className="text-link" onClick={() => selectOffer(item)}>Edit</button>
              <button type="button" className="text-link" disabled={busy} onClick={() => void withdraw(item)}>Withdraw</button></div>}
            {finished && !featured && <button type="button" className="outline-button" onClick={() => seedFromOffer(item)}><Plus size={14} /> Add finished piece to gallery</button>}
          </article>;
        })}</div>
      </div>
    </div>
    <div className="custom-admin-columns">
      <form id="custom-gallery-editor" className="paper-form studio-editor" onSubmit={(event) => void saveGallery(event)}>
        <span className="eyebrow">Public showcase</span><h3>{piece.id ? "Edit gallery piece" : "Add a finished custom piece"}</h3>
        <p className="quiet-note">Choose a finished paid offer or leave it blank for work you made earlier. This is a gallery entry, not a buyable product.</p>
        <div className="field"><label>Linked custom order (optional)</label><select value={piece.offerId} onChange={(event) => setPiece({ ...piece, offerId: event.target.value })}>
          <option value="">An earlier custom piece</option>
          {offers.filter((item) => item.status === "paid" && (!gallery.some((entry) => entry.offer_id === item.id) || item.id === piece.offerId)).map((item) =>
            <option key={item.id} value={item.id}>{item.name} · {item.customer_email}</option>)}</select></div>
        <div className="field"><label>Public name *</label><input required minLength={3} maxLength={100} value={piece.title} onChange={(event) => setPiece({ ...piece, title: event.target.value })} /></div>
        <div className="field"><label>Short story *</label><textarea required minLength={10} maxLength={1000} rows={4} value={piece.description} onChange={(event) => setPiece({ ...piece, description: event.target.value })} placeholder="Describe the finished piece, without the buyer’s private details" /></div>
        <div className="field"><label htmlFor="custom-gallery-photos"><Upload size={15} /> Finished photos (up to 8)</label><input id="custom-gallery-photos" type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif" disabled={busy || piece.images.length >= 8} onChange={(event) => { void upload(event.target.files); event.currentTarget.value = ""; }} /></div>
        <div className="custom-admin-photos">{piece.images.map((url, index) => <div key={url}><img src={url} alt={`Finished piece photo ${index + 1}`} />
          {index === 0 ? <span className="quiet-note">Cover photo</span> : <button type="button" className="text-link" onClick={() =>
            setPiece({ ...piece, images: [url, ...piece.images.filter((_, position) => position !== index)] })}>Make cover</button>}
          <button type="button" className="text-link" onClick={() => setPiece({ ...piece, images: piece.images.filter((_, position) => position !== index) })}>Remove</button></div>)}</div>
        <label className="consent"><input type="checkbox" checked={piece.permissionConfirmed} onChange={(event) => setPiece({ ...piece, permissionConfirmed: event.target.checked })} />
          <span>I have the customer’s permission to show this finished piece. The photos and description contain no private details or reference pictures.</span></label>
        <label className="consent"><input type="checkbox" checked={piece.published} onChange={(event) => setPiece({ ...piece, published: event.target.checked })} />
          <span>Show this piece on the public Custom Orders page</span></label>
        <div className="studio-email-actions"><button className="stitch-button" disabled={busy || !piece.images.length}><Save size={16} /> {busy ? "Saving…" : "Save gallery piece"}</button>
          {piece.id && <button type="button" className="outline-button" onClick={() => setPiece(emptyGallery)}>Add another</button>}</div>
      </form>
      <div className="paper-form studio-editor"><h3>Gallery</h3>
        <p className="quiet-note"><Link href="/custom-orders" target="_blank">View public Custom Orders page →</Link></p>
        {!loading && !gallery.length && <p className="quiet-note">Add a past piece here to start the gallery.</p>}
        <div className="custom-admin-list">{gallery.map((entry) => <article className="custom-admin-card" key={entry.id}>
          <div><strong>{entry.title}</strong><span className="status-pill">{entry.published ? "Public" : "Draft"}</span></div>
          {entry.images[0] && <img className="custom-admin-cover" src={entry.images[0]} alt={entry.title} />}
          <p>{entry.description}</p><button type="button" className="text-link" onClick={() => selectGallery(entry)}>Edit or hide</button>
          {entry.published && <div className="custom-admin-actions">
            <label className="field">Regular shop price (₹)<input type="number" min={1} max={100000} step={1}
              value={draftPrices[entry.id] || ""} onChange={(event) => setDraftPrices({ ...draftPrices, [entry.id]: event.target.value })}
              placeholder="Set a new public price" /></label>
            <button type="button" className="outline-button" disabled={busy} onClick={() => void createShopDraft(entry)}>
              <Plus size={14} /> Add to Shop draft</button>
          </div>}
        </article>)}</div>
      </div>
    </div>
    <p className="quiet-note"><Instagram size={14} /> Instagram is for talking through the design. Custom payments and order tracking stay on Campus Crochet.</p>
  </section>;
}
