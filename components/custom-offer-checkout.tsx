"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Script from "next/script";
import { ArrowRight, Check, LockKeyhole, ShieldCheck } from "lucide-react";
import { useAuth } from "./auth-provider";
import { money } from "@/lib/catalog";
import { indianStates } from "@/lib/indian-states";
import { deliveryChargePaise } from "@/lib/delivery-policy";
import { GiftDetailsFields } from "./gift-personalization";
import type { GiftPersonalization } from "@/lib/personalization";

type Offer = { id: string; name: string; description: string; timeline: string; pricePaise: number; status: string };
type Attempt = { id: string; token: string; orderId: string | null; amount: number; currency: string;
  key: string | null; accountId?: string; payment?: PaymentResult };
type PaymentResult = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayWindow = { Razorpay?: new (options: Record<string, unknown>) => {
  open: () => void; on: (name: string, callback: () => void) => void } };

export default function CustomOfferCheckout({ id, nonce }: { id: string; nonce?: string }) {
  const { user, ready, login, token, error: authError } = useAuth();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [paymentLocked, setPaymentLocked] = useState(false);
  const [scriptReady, setScriptReady] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [addressChoice, setAddressChoice] = useState<"Aditya Surampalem" | "Others">("Others");
  const [addressLine1, setAddressLine1] = useState("");
  const [areaStreet, setAreaStreet] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [deliveryPin, setDeliveryPin] = useState("");
  const [landmark, setLandmark] = useState("");
  const [personalization, setPersonalization] = useState<GiftPersonalization>({
    color: "As pictured", recipientName: "", occasion: "", message: "", hidePrice: false,
  });
  const key = useRef<string>("");
  const storageKey = `campus-custom-payment:${id}`;

  function remember(next: Attempt | null) {
    const owned = next ? { ...next, accountId: user?.uid } : null;
    setAttempt(owned);
    try { if (owned) sessionStorage.setItem(storageKey, JSON.stringify(owned));
      else sessionStorage.removeItem(storageKey); } catch { /* Storage may be unavailable. */ }
  }

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/custom-orders/offer/${id}`, {
        headers: { Authorization: `Bearer ${await token()}` }, cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not open your private offer.");
      setOffer(result.offer);
      if (result.attempt) {
        setAttempt((previous) => ({ ...result.attempt, accountId: user.uid,
          payment: previous?.accountId === user.uid && previous.id === result.attempt.id ? previous.payment : undefined }));
      } else {
        setAttempt(null);
        try { sessionStorage.removeItem(storageKey); } catch { /* Storage may be unavailable. */ }
      }
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not open your private offer."); }
    finally { setLoading(false); }
  }, [id, storageKey, token, user]);

  useEffect(() => {
    setOffer(null); setAttempt(null); setReceipt(null); setError("");
    key.current = crypto.randomUUID();
    if (!user) { setLoading(false); return; }
    setName(user.displayName || "");
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as Attempt;
        if (parsed.accountId === user.uid) setAttempt(parsed);
        else sessionStorage.removeItem(storageKey);
      }
    } catch { /* No previous attempt. */ }
    void load();
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/checkout/details", {
          headers: { Authorization: `Bearer ${await token()}` }, signal: controller.signal,
        });
        if (!response.ok) return;
        const { details } = await response.json();
        if (controller.signal.aborted || !details) return;
        setName(details.name || user.displayName || ""); setPhone(details.phone || "");
        setAddressChoice(details.addressChoice === "Aditya Surampalem" ? "Aditya Surampalem" : "Others");
        setAddressLine1(details.addressLine1 || ""); setAreaStreet(details.areaStreet || "");
        setCity(details.city || ""); setState(details.state || "");
        setDeliveryPin(details.deliveryPin || ""); setLandmark(details.landmark || "");
      } catch { /* Saved address is optional. */ }
    })();
    return () => controller.abort();
  }, [user?.uid, id, storageKey, load, token]);

  useEffect(() => {
    if (!paymentLocked) return;
    const shell = document.querySelector<HTMLElement>(".site-shell");
    if (!shell) return;
    const previous = shell.inert;
    const overflow = document.documentElement.style.overflow;
    shell.inert = true; document.documentElement.style.overflow = "hidden";
    return () => { shell.inert = previous; document.documentElement.style.overflow = overflow; };
  }, [paymentLocked]);

  async function readReceipt(current: Attempt) {
    const response = await fetch("/api/orders/status", { method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
      body: JSON.stringify({ id: current.id, token: current.token }) });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "Could not check payment status.");
    if (result.status === "paid") { setReceipt(result.receipt); remember(null); await load(); return true; }
    return false;
  }

  async function verify(current: Attempt, result: PaymentResult) {
    setBusy(true); setError("");
    remember({ ...current, payment: result });
    try {
      const response = await fetch("/api/payments/verify", { method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
        body: JSON.stringify({ id: current.id, token: current.token, ...result }) });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Could not verify payment.");
      await readReceipt(current);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Payment verification needs another try."); }
    finally { setBusy(false); setPaymentLocked(false); }
  }

  async function cancel(current: Attempt) {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/payments/cancel", { method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
        body: JSON.stringify({ id: current.id, token: current.token }) });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not check payment status.");
      if (result.status === "paid") await readReceipt(current);
      else if (result.status === "cancelled") {
        remember(null); key.current = crypto.randomUUID(); setNotice("This payment attempt was cancelled. You can try again."); await load();
      } else setNotice("No payment was found yet. Please check again after about two minutes, or continue the same payment.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not check payment status."); }
    finally { setBusy(false); setPaymentLocked(false); }
  }

  function openPayment(current: Attempt) {
    if (!current.orderId || !current.key) { setError("Payment is still being prepared. Please try again in a moment."); return; }
    const Razorpay = (window as unknown as RazorpayWindow).Razorpay;
    if (!Razorpay) { setError("Secure checkout is still loading. Please try again shortly."); return; }
    setBusy(true); setPaymentLocked(true); setNotice(""); setError("");
    try {
      let completed = false;
      const checkout = new Razorpay({ key: current.key, amount: current.amount,
        currency: "INR", order_id: current.orderId, name: "Campus Crochet",
        description: `Private custom order · ${offer?.name || "Handmade piece"}`,
        prefill: { name, email: user?.email || "", contact: phone },
        theme: { color: "#87502c" }, timeout: 900,
        handler: (result: PaymentResult) => { completed = true; void verify(current, result); },
        modal: { backdropclose: false, ondismiss: () => { if (!completed) {
          setPaymentLocked(false); setBusy(false);
          setNotice("Payment window closed. Continue this attempt or check its status before trying a new one.");
        } } },
      });
      checkout.on("payment.failed", () => setError("That payment did not go through. You can retry it or check the attempt below."));
      checkout.open();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Checkout could not open."); setBusy(false); setPaymentLocked(false); }
  }

  async function preparePayment(current: Attempt) {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/custom-orders/offer/${id}/prepare`, { method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
        body: JSON.stringify({ id: current.id, token: current.token }), signal: AbortSignal.timeout(30000) });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Payment could not be prepared.");
      const prepared = { ...result, accountId: user?.uid } as Attempt;
      remember(prepared);
      openPayment(prepared);
    } catch (cause) { setBusy(false); await load();
      setError(cause instanceof Error && cause.name === "TimeoutError"
        ? "Payment took too long to open. Check this attempt and try again in a moment."
        : cause instanceof Error ? cause.message : "Payment could not be prepared."); }
  }

  async function pay(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!offer || !scriptReady || attempt) return;
    setBusy(true); setError(""); setNotice("");
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const response = await fetch(`/api/custom-orders/offer/${id}/checkout`, { method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key.current,
          Authorization: `Bearer ${await token()}` },
        body: JSON.stringify({ ...fields, consent: fields.consent === "on", saveDetails: fields.saveDetails === "on",
          expectedAmount: offer.pricePaise, personalization }), signal: AbortSignal.timeout(30000) });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Checkout could not begin.");
      if (data.paid) { await readReceipt(data); setBusy(false); setPaymentLocked(false); return; }
      remember(data); openPayment(data);
    } catch (cause) { key.current = crypto.randomUUID(); setBusy(false); setPaymentLocked(false); await load();
      setError(cause instanceof Error && cause.name === "TimeoutError"
      ? "Payment took too long to open. Check this offer for an existing attempt before trying again."
      : cause instanceof Error ? cause.message : "Checkout could not begin.");
    }
  }

  return <main className="page-wrap custom-offer-page">
    <Script src="https://checkout.razorpay.com/v1/checkout.js" nonce={nonce} strategy="afterInteractive" onReady={() => setScriptReady(true)} />
    <section className="page-heading"><span className="eyebrow">Just for you</span><h1>Your private custom offer ♡</h1>
      <p>Review the agreed piece and price before paying on Campus Crochet.</p></section>
    {!ready || loading && user ? <p className="loading-note">Opening your offer…</p> : !user ?
      <section className="paper-form custom-offer-signin"><LockKeyhole /><h2>Continue with your Google account</h2>
        <p>Use the email you gave us in Instagram DMs. This offer can only be opened by that account.</p>
        <button className="google-button" onClick={() => void login(`/custom-orders/offer/${id}`)}><span>G</span> Continue with Google</button>
        {authError && <p className="form-error">{authError}</p>}</section> : <>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {offer && <>
        <section className="paper-form custom-offer-summary"><span className="eyebrow">Agreed in Instagram DMs</span>
          <h2>{offer.name}</h2><p>{offer.description}</p>
          <div className="custom-offer-facts"><span><strong>Piece price</strong>{money(offer.pricePaise / 100)}</span>
            <span><strong>Estimated making time</strong>{offer.timeline}</span><span><strong>Delivery</strong>{deliveryChargePaise(offer.pricePaise, true) ? "₹30" : "Free"}</span></div>
          <p className="quiet-note">This is the private offer for {user.email}. Check the details before paying. If anything needs changing, DM us first.</p>
        </section>
        {receipt || offer.status === "paid" ? <section className="paper-form custom-offer-result"><Check /><h2>Custom order confirmed ♡</h2>
          <p>{receipt ? `Reference: ${receipt}. ` : ""}You can follow your piece in your profile. Your confirmation email arrives after verified payment.</p>
          <Link className="stitch-button" href="/account">Track your order <ArrowRight size={16} /></Link></section>
          : attempt && attempt.accountId === user.uid ? <section className="paper-form custom-offer-result"><h2>Your payment attempt</h2>
            <p>Reference: {attempt.id}. Continue it, or check its status before starting a new one.</p>
            {attempt.payment ? <button className="stitch-button" disabled={busy} onClick={() => void verify(attempt, attempt.payment!)}>Retry verification</button>
              : attempt.orderId ? <button className="stitch-button" disabled={busy} onClick={() => openPayment(attempt)}>Continue payment</button>
              : <button className="stitch-button" disabled={busy} onClick={() => void preparePayment(attempt)}>{busy ? "Preparing payment…" : "Try opening payment"}</button>}
            {attempt.orderId && <button className="outline-button" disabled={busy} onClick={() => void cancel(attempt)}>Check status / cancel attempt</button>}</section>
          : offer.status === "pending" ? <section className="paper-form custom-offer-result"><h2>Payment is being prepared</h2>
            <p>Refresh this offer in a moment. If you need help, contact us with the offer link.</p>
            <button className="outline-button" onClick={() => void load()}>Refresh payment status</button></section>
          : <section className="paper-form custom-offer-form"><h2>Contact and delivery</h2>
            <p className="form-intro">Your confirmation will go to {user.email}. Your final total is {money((offer.pricePaise + deliveryChargePaise(offer.pricePaise, true)) / 100)}.</p>
            <form onSubmit={(event) => void pay(event)}>
              <div className="field"><label htmlFor="custom-name">Full name *</label><input id="custom-name" name="name" required minLength={2} maxLength={80} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></div>
              <div className="field"><label htmlFor="custom-phone">Indian mobile number *</label><input id="custom-phone" name="phone" required type="tel" pattern="(?:[+]91[ -]?)?[6-9](?:[ -]?[0-9]){9}" minLength={10} maxLength={24} autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="9876543210" /></div>
              <div className="field"><label htmlFor="custom-delivery">Delivery option *</label><select id="custom-delivery" name="addressChoice" value={addressChoice} onChange={(event) => setAddressChoice(event.target.value as "Aditya Surampalem" | "Others")}>
                <option value="Others">Home delivery</option><option value="Aditya Surampalem">Aditya Surampalem</option></select></div>
              {addressChoice === "Others" && <>
                <div className="field"><label htmlFor="custom-line1">Flat or house number, building *</label><input id="custom-line1" name="addressLine1" required minLength={3} maxLength={120} autoComplete="address-line1" value={addressLine1} onChange={(event) => setAddressLine1(event.target.value)} /></div>
                <div className="field"><label htmlFor="custom-street">Area, street *</label><input id="custom-street" name="areaStreet" required minLength={3} maxLength={120} autoComplete="address-line2" value={areaStreet} onChange={(event) => setAreaStreet(event.target.value)} /></div>
                <div className="form-columns"><div className="field"><label htmlFor="custom-city">Town or city *</label><input id="custom-city" name="city" required minLength={2} maxLength={80} autoComplete="address-level2" value={city} onChange={(event) => setCity(event.target.value)} /></div>
                  <div className="field"><label htmlFor="custom-state">State *</label><select id="custom-state" name="state" required autoComplete="address-level1" value={state} onChange={(event) => setState(event.target.value)}><option value="">Select state</option>
                    {indianStates.map((item) => <option key={item} value={item}>{item.replace(/^THE /, "").toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase())}</option>)}</select></div></div>
                <div className="form-columns"><div className="field"><label htmlFor="custom-pin">PIN code *</label><input id="custom-pin" name="deliveryPin" inputMode="numeric" required pattern="[1-9][0-9]{5}" maxLength={6} autoComplete="postal-code" value={deliveryPin} onChange={(event) => setDeliveryPin(event.target.value.replace(/\D/g, "").slice(0, 6))} /><small>We check that the PIN matches your town and state.</small></div>
                  <div className="field"><label htmlFor="custom-landmark">Landmark (optional)</label><input id="custom-landmark" name="landmark" maxLength={120} value={landmark} onChange={(event) => setLandmark(event.target.value)} /></div></div>
              </>}
              <section className="gift-personalization" aria-label="Personalize your custom order">
                <div className="checkout-personalization-intro"><span className="eyebrow">The personal touch</span>
                  <h3>Make this piece yours</h3>
                  <p>Your custom design is already agreed. Add a name, occasion or message for a complimentary handwritten card.</p></div>
                <GiftDetailsFields id={`custom-${id}`} value={personalization} onChange={setPersonalization} />
              </section>
              <div className="honeypot" aria-hidden="true"><input name="website" tabIndex={-1} autoComplete="off" aria-label="Website" /></div>
              <p className="quiet-note">Orders cannot be cancelled after payment. We do not offer voluntary returns or exchanges. <Link href="/policies#cancellations">Read the store policy</Link>.</p>
              <label className="consent"><input name="consent" type="checkbox" required /><span>I approve this custom design and price, and agree to my details being used to fulfil the order. <Link href="/privacy">Privacy details</Link></span></label>
              <label className="consent"><input name="saveDetails" type="checkbox" defaultChecked /><span>Save my contact and delivery details for next time.</span></label>
              <button className="stitch-button full-button" disabled={busy || !scriptReady}>{busy ? "Opening secure checkout…" : `Pay securely · ${money((offer.pricePaise + deliveryChargePaise(offer.pricePaise, true)) / 100)}`} <LockKeyhole size={16} /></button>
              <p className="quiet-note"><ShieldCheck size={15} /> Payment is handled securely by Razorpay. We do not see your card or UPI details.</p>
            </form>
          </section>}
      </>}
    </>}
  </main>;
}
