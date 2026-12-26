"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Script from "next/script";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Check,
  LockKeyhole,
  MapPin,
  ShoppingBag,
  ShieldCheck,
} from "lucide-react";
import { useShop } from "./site-shell";
import { useAuth } from "./auth-provider";
import { money, maxQuantity, type Product } from "@/lib/catalog";
import ProductPrice from "./product-price";
import { indianStates } from "@/lib/indian-states";
import GiftPersonalizationForm, { personalizationSummary } from "./gift-personalization";
import { defaultPersonalization, type GiftPersonalization } from "@/lib/personalization";
import { cartColorsFor, defaultCartColor } from "@/lib/cart-colors";
import { deliveryChargePaise } from "@/lib/delivery-policy";
type PaymentResult = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};
type Attempt = {
  id: string;
  token: string;
  orderId: string;
  amount: number;
  currency: string;
  key: string;
  testMode: boolean;
  payment?: PaymentResult;
  accountId?: string;
};
type Receipt = {
  id: string;
  receipt: string;
  amount: number;
  subtotalPaise: number;
  deliveryPaise: number;
  deliveryChoice: string;
  deliveryAddress: string;
  deliveryPin: string;
  items: { id: string; name: string; quantity: number; price: number; personalizations: GiftPersonalization[] }[];
  status: string;
};
type DeliveryQuote = { subtotalPaise: number; deliveryPaise: number; totalPaise: number };
type RazorpayOptions = {
  key: string;
  amount: number;
  currency: string;
  order_id: string;
  name: string;
  description: string;
  prefill: { name: string; email: string; contact: string };
  theme: { color: string };
  timeout: number;
  handler: (result: PaymentResult) => void;
  modal: { ondismiss: () => void; backdropclose: boolean };
};
declare global {
  interface Window {
    Razorpay: new (options: RazorpayOptions) => {
      open: () => void;
      on: (name: string, fn: () => void) => void;
    };
  }
}
export default function Checkout({
  testMode,
  nonce,
}: {
  testMode: boolean;
  nonce?: string;
}) {
  const { cart, cartColors, refreshPreferences, ready, catalog } = useShop(),
    { user, login, token, error: authError } = useAuth(),
    params = useSearchParams(),
    buy = params.get("buy"),
    directColor = params.get("color"),
    requested = Number(params.get("quantity") || 1);
  const direct = catalog.find((p) => p.id === buy);
  const items = direct
    ? [
        {
          ...direct,
          quantity: Math.min(
            maxQuantity(direct),
            Number.isInteger(requested) && requested > 0 ? requested : 1,
          ),
        },
      ]
    : catalog
        .filter((p) => cart[p.id] > 0)
        .map((p) => ({ ...p, quantity: cart[p.id] }));
  const total = items.reduce((s, p) => s + p.price * p.quantity, 0),
    [name, setName] = useState(""),
    [phone, setPhone] = useState(""),
    [addressChoice, setAddressChoice] = useState<"Aditya Surampalem" | "Others">("Aditya Surampalem"),
    [addressLine1, setAddressLine1] = useState(""),
    [areaStreet, setAreaStreet] = useState(""),
    [city, setCity] = useState(""),
    [state, setState] = useState(""),
    [landmark, setLandmark] = useState(""),
    [deliveryPin, setDeliveryPin] = useState(""),
    [deliveryQuote, setDeliveryQuote] = useState<{ key: string; value: DeliveryQuote } | null>(null),
    [quoteError, setQuoteError] = useState(""),
    [quoting, setQuoting] = useState(false),
    [busy, setBusy] = useState(false),
    [paymentLocked, setPaymentLocked] = useState(false),
    [error, setError] = useState(""),
    [paymentNotice, setPaymentNotice] = useState(""),
    [scriptReady, setScriptReady] = useState(false),
    [attempt, setAttempt] = useState<Attempt | null>(null),
    [receipt, setReceipt] = useState<Receipt | null>(null),
    [personalizations, setPersonalizations] = useState<Record<string, GiftPersonalization[]>>({}),
    [receiptOwner, setReceiptOwner] = useState<string | null>(null);
  const activeAttempt = user && attempt?.accountId === user.uid ? attempt : null;
  const activeReceipt = user && receiptOwner === user.uid ? receipt : null;
  const itemSignature = JSON.stringify(items.map((item) => [item.id, item.quantity, item.price]));
  const quoteKey = JSON.stringify([deliveryPin, state, city.trim(), itemSignature]);
  const liveQuote = addressChoice === "Others" && deliveryQuote?.key === quoteKey ? deliveryQuote.value : null;
  const displayedDeliveryPaise = addressChoice === "Others" ? liveQuote?.deliveryPaise : deliveryChargePaise(Math.round(total * 100), false);
  function chosenColor(product: Product, index: number) {
    if (direct) return product.colorOptions?.find((option) => option.name === directColor)?.name || defaultCartColor(product);
    return cartColorsFor(product, cart[product.id] || 0, cartColors[product.id])[index] || defaultCartColor(product);
  }
  function giftChoice(product: Product, index: number): GiftPersonalization {
    return { ...defaultPersonalization(product), ...personalizations[product.id]?.[index],
      color: chosenColor(product, index) };
  }
  useEffect(() => {
    if (!paymentLocked) return;
    const site = document.querySelector<HTMLElement>(".site-shell");
    if (!site) return;
    const wasInert = site.inert;
    const previousOverflow = document.documentElement.style.overflow;
    site.inert = true;
    document.documentElement.style.overflow = "hidden";
    return () => {
      site.inert = wasInert;
      document.documentElement.style.overflow = previousOverflow;
    };
  }, [paymentLocked]);
  useEffect(() => {
    setName(user?.displayName || "");
    setPhone("");
    setAddressChoice("Aditya Surampalem");
    setAddressLine1(""); setAreaStreet(""); setCity(""); setState(""); setLandmark(""); setDeliveryPin("");
    if (!user) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/checkout/details", {
          signal: controller.signal,
          headers: { Authorization: `Bearer ${await token()}` },
        });
        if (!response.ok) return;
        const { details } = await response.json();
        if (controller.signal.aborted || !details) return;
        setName(details.name || user.displayName || "");
        setPhone(details.phone || "");
        setAddressChoice(details.addressChoice === "Others" ? "Others" : "Aditya Surampalem");
        setAddressLine1(details.addressLine1 || ""); setAreaStreet(details.areaStreet || "");
        setCity(details.city || ""); setState(details.state || "");
        setLandmark(details.landmark || ""); setDeliveryPin(details.deliveryPin || "");
      } catch { /* Saved details are optional; checkout still works. */ }
    })();
    return () => controller.abort();
  }, [user?.uid, user?.displayName, token]);
  useEffect(() => {
    setDeliveryQuote(null);
    setQuoteError("");
    setQuoting(false);
    if (addressChoice !== "Others" || !user || !state || city.trim().length < 2 || !/^[1-9]\d{5}$/.test(deliveryPin) || !items.length) return;
    const controller = new AbortController();
    setQuoting(true);
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/delivery/quote", {
          method: "POST", signal: controller.signal,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
          body: JSON.stringify({ deliveryPin, state, city: city.trim(), items: JSON.parse(itemSignature).map(([id, quantity]: [string, number, number]) => ({ id, quantity })) }),
        });
        const result = await response.json();
        if (!response.ok) throw Error(result.error || "Delivery quote is unavailable.");
        if (result.subtotalPaise !== Math.round(total * 100)) throw Error("A product price changed. Refresh checkout before paying.");
        if (!controller.signal.aborted) setDeliveryQuote({ key: quoteKey, value: result as DeliveryQuote });
      } catch (cause) {
        if (!controller.signal.aborted) setQuoteError(cause instanceof Error ? cause.message : "Delivery quote is unavailable.");
      } finally { if (!controller.signal.aborted) setQuoting(false); }
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [addressChoice, deliveryPin, state, city, itemSignature, quoteKey, total, user?.uid, token]);
  const key = useRef("");
  const dismissCheckTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveUserUid = useRef<string | null>(null);
  liveUserUid.current = user?.uid || null;
  useEffect(() => () => {
    if (dismissCheckTimer.current) clearTimeout(dismissCheckTimer.current);
  }, [user?.uid]);
  useEffect(() => {
    setAttempt(null);
    setReceipt(null);
    setReceiptOwner(null);
    setPersonalizations({});
    if (!user) return;
    key.current = crypto.randomUUID();
    try {
      const saved = sessionStorage.getItem("campus-payment");
      if (saved) {
        const previous = JSON.parse(saved) as Attempt;
        if (previous.accountId === user.uid) setAttempt(previous);
        else sessionStorage.removeItem("campus-payment");
      }
    } catch {}
  }, [user?.uid]);
  function remember(value: Attempt | null) {
    if (liveUserUid.current !== (user?.uid || null)) return;
    const ownedValue = value ? { ...value, accountId: user?.uid } : null;
    setAttempt(ownedValue);
    if (ownedValue) sessionStorage.setItem("campus-payment", JSON.stringify(ownedValue));
    else sessionStorage.removeItem("campus-payment");
  }
  async function readReceipt(value: Attempt) {
    const response = await fetch("/api/orders/status", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
        body: JSON.stringify({ id: value.id, token: value.token }),
      }),
      data = await response.json();
    if (!response.ok) throw Error(data.error);
    if (data.status === "paid") {
      if (liveUserUid.current !== user?.uid) return false;
      setReceipt(data);
      setReceiptOwner(user?.uid || null);
      remember(null);
      if (!buy) await refreshPreferences();
      return true;
    }
    return false;
  }
  async function verify(value: Attempt, result: PaymentResult) {
    if (dismissCheckTimer.current) clearTimeout(dismissCheckTimer.current);
    setBusy(true);
    setPaymentNotice("");
    const recovery = { ...value, payment: result };
    remember(recovery);
    try {
      const response = await fetch("/api/payments/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
          body: JSON.stringify({ id: value.id, token: value.token, ...result }),
        }),
        data = await response.json();
      if (!response.ok) throw Error(data.error);
      await readReceipt(value);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Payment verification is taking a little longer. Your reference is saved; please retry verification.",
      );
    } finally {
      setBusy(false);
      setPaymentLocked(false);
    }
  }
  async function cancel(value: Attempt) {
    setPaymentLocked(false);
    setBusy(true);
    try {
      const response = await fetch("/api/payments/cancel", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` },
          body: JSON.stringify({ id: value.id, token: value.token }),
          signal: AbortSignal.timeout(15000),
        }),
        data = await response.json();
      if (!response.ok) throw Error(data.error);
      if (data.status === "paid") await readReceipt(value);
      else if (data.status === "cancelled") {
        if (dismissCheckTimer.current) clearTimeout(dismissCheckTimer.current);
        remember(null);
        key.current = crypto.randomUUID();
        setError("");
        setPaymentNotice("Payment window closed. Your bag is safe; you can try again.");
      } else {
        setError("");
        setPaymentNotice("No completed payment was found yet. You can continue this payment now. To cancel it, check again in about two minutes so any payment in progress can be detected safely.");
      }
    } catch (e) {
      setError(
        e instanceof Error && e.name !== "TimeoutError" && e.name !== "AbortError"
          ? e.message : "The payment check took too long. You can retry it; your bag is safe.",
      );
    } finally {
      setBusy(false);
    }
  }
  function dismissPayment(value: Attempt) {
    setPaymentLocked(false);
    setBusy(false);
    setError("");
    setPaymentNotice("Payment window closed. You can continue the same payment now. We will check whether it can be cancelled after about two minutes.");
    if (dismissCheckTimer.current) clearTimeout(dismissCheckTimer.current);
    dismissCheckTimer.current = setTimeout(() => void cancel(value), 2 * 60 * 1000);
  }
  function openPayment(value: Attempt) {
    if (dismissCheckTimer.current) clearTimeout(dismissCheckTimer.current);
    if (!window.Razorpay) {
      setError("Secure checkout is still loading. Please try again in a moment.");
      setBusy(false);
      setPaymentLocked(false);
      return;
    }
    setBusy(true);
    setPaymentLocked(true);
    setError("");
    setPaymentNotice("");
    try {
      let completed = false;
      const checkout = new window.Razorpay({
        key: value.key,
        amount: value.amount,
        currency: "INR",
        order_id: value.orderId,
        name: "Campus-Crochet",
        description: `Your handmade little things · ${value.id}`,
        prefill: { name, email: user?.email || "", contact: phone },
        theme: { color: "#87502c" },
        timeout: 900,
        handler: (result) => { completed = true; void verify(value, result); },
        modal: { backdropclose: false, ondismiss: () => { if (!completed) dismissPayment(value); } },
      });
      checkout.on("payment.failed", () =>
        setError("That payment did not go through. You can retry in Razorpay or close it and try again."),
      );
      checkout.open();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your payment could not start. Please try again.");
      setBusy(false);
      setPaymentLocked(false);
    }
  }
  async function pay(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (addressChoice === "Others" && !liveQuote) {
      setError("Enter a town, state and matching PIN, then wait for the total before paying.");
      return;
    }
    if (!scriptReady || !window.Razorpay) {
      setError(
        "Secure checkout is still loading. Please try again in a moment.",
      );
      return;
    }
    if (activeAttempt) {
      setError(
        "Please finish or cancel the saved payment attempt below first.",
      );
      return;
    }
    setBusy(true);
    setPaymentLocked(true);
    setError("");
    setPaymentNotice("");
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const response = await fetch("/api/orders", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": key.current,
            Authorization: `Bearer ${await token()}`,
          },
          body: JSON.stringify({
            ...fields,
            consent: fields.consent === "on",
            saveDetails: fields.saveDetails === "on",
            expectedAmount: addressChoice === "Others" ? liveQuote!.totalPaise : Math.round(total * 100) + deliveryChargePaise(Math.round(total * 100), false),
            directBuy: !!buy,
            items: items.map((p) => ({ id: p.id, quantity: p.quantity })),
            personalizations: Object.fromEntries(items.map((p) => [p.id,
              Array.from({ length: p.quantity }, (_, index) => giftChoice(p, index))])),
          }),
        }),
        data = await response.json();
      if (!response.ok) throw Error(data.error);
      const value = data as Attempt;
      remember(value);
      if (data.paid) {
        await readReceipt(value);
        setBusy(false);
        setPaymentLocked(false);
        return;
      }
      openPayment(value);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Your payment could not start. Please try again.",
      );
      key.current = crypto.randomUUID();
      setBusy(false);
      setPaymentLocked(false);
    }
  }
  if (activeReceipt)
    return (
      <main className="page-wrap receipt-page">
        <div className="receipt-check">
          <Check />
        </div>
        <span className="eyebrow">
          {testMode
            ? "A successful test checkout"
            : "Your made-to-order piece is confirmed"}
        </span>
        <h1>
          {testMode
            ? "Test payment confirmed"
            : "Thank you for choosing handmade"}{" "}
          ♡
        </h1>
        <p>
          {testMode
            ? "No real money was charged. This order is recorded in the test shop."
            : "Your payment is confirmed. We will make your piece and dispatch it in 5–7 working days."}
        </p>
        <div className="receipt-paper">
          <span>Keep this little reference</span>
          <h2>{activeReceipt.receipt}</h2>
          {activeReceipt.items.map((i) => (
            <div className="receipt-item" key={i.id}>
              <span>{i.name} × {i.quantity}
                {i.personalizations?.map((choice, index) => personalizationSummary(choice).length > 0 && <small className="personalization-summary" key={index}>
                  {i.quantity > 1 && <b>Piece {index + 1}</b>}
                  {personalizationSummary(choice).map((line) => <span key={line}>{line}</span>)}
                </small>)}
              </span>
              <strong>{money(i.price * i.quantity)}</strong>
            </div>
          ))}
          <div className="total-line"><span>Subtotal</span><strong>{money(activeReceipt.subtotalPaise / 100)}</strong></div>
          <div className="total-line"><span>Delivery</span><strong>{activeReceipt.deliveryPaise ? money(activeReceipt.deliveryPaise / 100) : "Free"}</strong></div>
          <div className="total-line">
            <strong>Paid total (INR)</strong>
            <strong>{money(activeReceipt.amount / 100)}</strong>
          </div>
          <p>Delivery location: {activeReceipt.deliveryChoice}{activeReceipt.deliveryAddress ? ` · ${activeReceipt.deliveryAddress}` : ""}{activeReceipt.deliveryPin ? ` · ${activeReceipt.deliveryPin}` : ""}.</p>
          <div className="receipt-tracking">
            <strong>Track your order in your profile</strong>
            <p>Check your profile regularly to see each update as your piece is made and dispatched.</p>
          </div>
        </div>
        <div className="receipt-actions">
          <Link className="stitch-button" href="/account">
            Track your order <ArrowRight size={15} />
          </Link>
          <a className="outline-button" href={`mailto:support@campus-crochet.tech?subject=${encodeURIComponent(`Order ${activeReceipt.receipt}`)}`}>Ask support about this order</a>
        </div>
      </main>
    );
  return (
    <main className="page-wrap checkout-page">
      <Script
        nonce={nonce}
        src="https://checkout.razorpay.com/v1/checkout.js"
        onReady={() => setScriptReady(true)}
        onError={() =>
          setError(
            "Razorpay could not load. Check your connection and try again.",
          )
        }
      />
      <section className="page-heading">
        <span className="eyebrow">Final step</span>
        <h1>Secure checkout</h1>
        <p>Review your details and total before continuing to Razorpay.</p>
      </section>
      {testMode && (
        <div className="test-mode-banner">
          <ShieldCheck size={18} />
          <div>
            <strong>Razorpay test mode</strong>
            <span>
              No real money is charged. Use Razorpay test payment details.
            </span>
          </div>
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {paymentNotice && <p className="form-success" role="status">{paymentNotice}</p>}
      {activeAttempt && (
        <section className="payment-recovery paper-form">
          <h2>Your payment attempt</h2>
          <p>
            Reference: {activeAttempt.id}. Continue this payment, or check its status before starting another.
          </p>
          {activeAttempt.payment ? (
            <button
              disabled={busy}
              className="stitch-button"
              onClick={() => void verify(activeAttempt, activeAttempt.payment!)}
            >
              Retry payment verification
            </button>
          ) : (
            <>
              <button className="stitch-button" disabled={busy}
                onClick={() => openPayment(activeAttempt)}>
                Continue this payment
              </button>
              <button className="outline-button" disabled={busy}
                onClick={() => void cancel(activeAttempt)}>
                Check status / cancel attempt
              </button>
            </>
          )}
          <a href="mailto:support@campus-crochet.tech" className="text-link">Need a hand? Email support</a>
        </section>
      )}
      {!ready ? (
        <p className="loading-note">Getting your little bag ready…</p>
      ) : !items.length && !activeAttempt ? (
        <div className="empty-state">
          <ShoppingBag />
          <h2>Your little bag is waiting.</h2>
          <p>Choose something lovely before checking out.</p>
          <Link className="stitch-button" href="/shop">
            Explore the collection <ArrowRight size={15} />
          </Link>
        </div>
      ) : (
        items.length > 0 && (
          <div className="checkout-layout">
            <section className="paper-form">
              <h2>Your order details</h2>
              {!user ? (
                <div className="checkout-signin">
                  <LockKeyhole />
                  <p>
                    Continue with Google to enter your details, save your address and track the order.
                  </p>
                  <button
                    className="google-button"
                    onClick={() => void login("/checkout")}
                  >
                    <span>G</span> Continue with Google
                  </button>
                  {authError && <p className="form-error">{authError}</p>}
                </div>
              ) : (
                <form onSubmit={pay}>
                  <div className="checkout-personalization-intro"><span className="eyebrow">The personal touch</span>
                    <h3>Make each piece yours</h3><p>Your shop colour is saved. Add a name, occasion or message for a complimentary handwritten card.</p></div>
                  {items.flatMap((product) => Array.from({ length: product.quantity }, (_, index) => {
                    const choice = giftChoice(product, index);
                    return <GiftPersonalizationForm key={`${product.id}-${index}`} product={product} number={index + 1} quantity={product.quantity}
                      value={choice} onChange={(next) => setPersonalizations((previous) => {
                        const entries = Array.from({ length: product.quantity }, (_, i) => previous[product.id]?.[i] || giftChoice(product, i));
                        entries[index] = next;
                        return { ...previous, [product.id]: entries };
                      })} />;
                  }))}
                  <h3 className="checkout-contact-heading">Contact and delivery</h3>
                  <p className="form-intro">Signed in as {user.email}. Your order confirmation will go to this address.</p>
                  <p className="quiet-note">Made to order · ₹30 delivery, free above ₹750 · Dispatch in 5–7 working days after payment confirmation.</p>
                  <div className="field">
                    <label htmlFor="checkout-name">Full name *</label>
                    <input
                      id="checkout-name"
                      name="name"
                      required
                      minLength={2}
                      maxLength={80}
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      autoComplete="name"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="checkout-email">Registered email address</label>
                    <input
                      id="checkout-email"
                      type="email"
                      value={user.email || ""}
                      readOnly
                      autoComplete="email"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="checkout-phone">
                      Indian mobile number (+91) *
                    </label>
                    <input
                      id="checkout-phone"
                      name="phone"
                      type="tel"
                      required
                      pattern="(?:[+]91[ -]?)?[6-9](?:[ -]?[0-9]){9}"
                      minLength={10}
                      maxLength={24}
                      placeholder="9876543210 or +91 9876543210"
                      autoComplete="tel"
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                    />
                    <small>Use a 10-digit Indian mobile number starting with 6–9. You may include +91.</small>
                  </div>
                  <div className="field">
                    <label htmlFor="address-choice">Delivery option *</label>
                    <select id="address-choice" name="addressChoice" value={addressChoice} onChange={(e) => setAddressChoice(e.target.value as "Aditya Surampalem" | "Others")}>
                      <option value="Aditya Surampalem">Aditya Surampalem</option>
                      <option value="Others">Home delivery</option>
                    </select>
                  </div>
                  {addressChoice === "Others" && <>
                    <div className="field"><label htmlFor="address-line1">Flat or house number, building *</label>
                      <input id="address-line1" name="addressLine1" required minLength={3} maxLength={120} autoComplete="address-line1" value={addressLine1} onChange={(e) => setAddressLine1(e.target.value)} placeholder="Flat 2, Lotus Building" /></div>
                    <div className="field"><label htmlFor="area-street">Area, street *</label>
                      <input id="area-street" name="areaStreet" required minLength={3} maxLength={120} autoComplete="address-line2" value={areaStreet} onChange={(e) => setAreaStreet(e.target.value)} placeholder="South Street, Anna Nagar" /></div>
                    <div className="form-columns">
                      <div className="field"><label htmlFor="delivery-city">Town or city *</label>
                        <input id="delivery-city" name="city" required minLength={2} maxLength={80} autoComplete="address-level2" value={city} onChange={(e) => setCity(e.target.value)} /></div>
                      <div className="field"><label htmlFor="delivery-state">State or union territory *</label>
                        <select id="delivery-state" name="state" required autoComplete="address-level1" value={state} onChange={(e) => setState(e.target.value)}>
                          <option value="">Select state</option>
                          {indianStates.map((item) => <option key={item} value={item}>{item.replace(/^THE /, "").toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase())}</option>)}
                        </select></div>
                    </div>
                    <div className="form-columns">
                      <div className="field"><label htmlFor="delivery-pin">Delivery PIN code *</label>
                        <input id="delivery-pin" name="deliveryPin" inputMode="numeric" autoComplete="postal-code" required pattern="[1-9][0-9]{5}" maxLength={6} value={deliveryPin} onChange={(e) => setDeliveryPin(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="Six-digit PIN" />
                        {quoting && <small>Checking your PIN and total…</small>}
                        {quoteError && <small className="form-error" role="alert">{quoteError}</small>}
                      </div>
                      <div className="field"><label htmlFor="delivery-landmark">Landmark (optional)</label>
                        <input id="delivery-landmark" name="landmark" maxLength={120} value={landmark} onChange={(e) => setLandmark(e.target.value)} placeholder="Near the park" /></div>
                    </div>
                  </>}
                  <div className="honeypot" aria-hidden="true">
                    <input
                      name="website"
                      tabIndex={-1}
                      autoComplete="off"
                      aria-label="Website"
                    />
                  </div>
                  <p className="quiet-note">Orders cannot be cancelled after payment. We do not offer voluntary returns or exchanges. <Link href="/policies#cancellations">Read the store policy</Link>.</p>
                  <label className="consent">
                    <input name="consent" type="checkbox" required />
                    <span>
                      I have checked my order and agree to my details being used
                      to fulfil it. <Link href="/privacy">Privacy details</Link>
                    </span>
                  </label>
                  <label className="consent"><input name="saveDetails" type="checkbox" defaultChecked />
                    <span>Save my contact and delivery details for next time.</span></label>
                  <button
                    className="stitch-button full-button"
                    disabled={
                      busy ||
                      (addressChoice === "Others" && !liveQuote) ||
                      !scriptReady ||
                      !!activeAttempt ||
                      items.some((p) => p.quantity > maxQuantity(p))
                    }
                  >
                    {busy
                      ? "Opening secure checkout…"
                      : addressChoice === "Others" && !liveQuote ? "Enter a matching PIN to see total" : `Continue to Razorpay · ${money((addressChoice === "Others" ? liveQuote!.totalPaise : Math.round(total * 100) + deliveryChargePaise(Math.round(total * 100), false)) / 100)}`}{" "}
                    <LockKeyhole size={16} />
                  </button>
                  <p className="quiet-note">
                    {testMode
                      ? "Test checkout · No real charges"
                      : "Your payment is completed securely by Razorpay. We do not receive your card or UPI details."}
                  </p>
                </form>
              )}
            </section>
            <aside className="checkout-summary">
              <h2>Your little collection</h2>
              {items.map((p) => (
                <div className="checkout-item" key={p.id}>
                  <Link href={`/products/${p.id}`}>
                    <img src={p.colorOptions?.find((option) => option.name === chosenColor(p, 0))?.image || p.gallery[0]} alt={p.name} />
                  </Link>
                  <div>
                    <Link href={`/products/${p.id}`}>{p.name}</Link>
                    <p>Quantity {p.quantity}</p>
                    {!!p.colorOptions?.length && <small className="checkout-colour-summary">
                      {Array.from({ length: p.quantity }, (_, index) => <span key={index}>
                        {p.quantity > 1 ? `Piece ${index + 1}: ` : ""}{chosenColor(p, index)}
                      </span>)}
                    </small>}
                    {p.quantity > maxQuantity(p) && (
                      <span className="form-error">
                        Please update this quantity.
                      </span>
                    )}
                  </div>
                  <strong><ProductPrice product={p} quantity={p.quantity} showSavings={false} /></strong>
                </div>
              ))}
              <div className="total-line">
                <span>Subtotal</span>
                <strong>{money(total)}</strong>
              </div>
              <div className="total-line">
                <span>Delivery</span>
                <span>{displayedDeliveryPaise == null ? "Confirm PIN to see total" : displayedDeliveryPaise ? money(displayedDeliveryPaise / 100) : "Free"}</span>
              </div>
              <div className="total-line grand-total">
                <strong>Total (INR)</strong>
                <strong>{addressChoice === "Others" ? liveQuote ? money(liveQuote.totalPaise / 100) : "Pending delivery quote" : money(total + deliveryChargePaise(Math.round(total * 100), false) / 100)}</strong>
              </div>
              <div className="pickup-note">
                <MapPin size={20} />
                <p>
                  ₹30 delivery on orders up to ₹750; free above ₹750. For home delivery, enter a town, state and matching Indian PIN before payment.
                </p>
              </div>
              <Link className="text-link" href="/shop">
                A little more browsing <ArrowRight size={13} />
              </Link>
            </aside>
          </div>
        )
      )}
    </main>
  );
}
