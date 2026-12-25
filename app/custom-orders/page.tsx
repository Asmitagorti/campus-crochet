import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Instagram, ArrowRight, Heart } from "lucide-react";
import { adminDatabase } from "@/lib/supabase-admin";
import { loadDisplayMode } from "@/lib/site-mode";
import { instagramHandle, instagramUrl } from "@/lib/social";
import { Sprig } from "@/components/design";

export const metadata: Metadata = {
  title: "Custom crochet orders | Campus Crochet",
  description: "Explore handmade custom crochet pieces and ask Campus Crochet to make something just for you.",
};
export const dynamic = "force-dynamic";

type GalleryEntry = { id: string; title: string; description: string; images: string[] };

export default async function CustomOrdersPage() {
  if (await loadDisplayMode() === "poll") redirect("/vote");
  const { data, error } = await adminDatabase().from("custom_gallery")
    .select("id,title,description,images").eq("published", true)
    .order("created_at", { ascending: false }).limit(60);
  if (error) throw error;
  const gallery = (data || []) as GalleryEntry[];
  return <main className="custom-orders-page">
    <section className="page-heading custom-orders-heading">
      <Sprig className="heading-sprig" />
      <span className="eyebrow">Made just for someone</span>
      <h1>Your idea, made with yarn <span>♡</span></h1>
      <p>Have a crochet piece in mind? Share your reference pictures with me on Instagram. We’ll agree on the details and price before you pay on Campus Crochet.</p>
      <a className="stitch-button" href={instagramUrl} target="_blank" rel="noopener noreferrer"><Instagram size={17} /> DM {instagramHandle} <ArrowRight size={16} /></a>
    </section>
    <section className="page-wrap custom-orders-steps" aria-label="How custom orders work">
      <div><span>01</span><h2>Send your idea</h2><p>DM me a picture and tell me what you would like made.</p></div>
      <div><span>02</span><h2>Agree on the details</h2><p>I’ll confirm what I can make, the price and the estimated time.</p></div>
      <div><span>03</span><h2>Pay on the website</h2><p>I’ll send you a private offer link. After payment, track your order in your profile.</p></div>
    </section>
    <section className="page-wrap custom-gallery-section">
      <div className="section-title"><div><span className="eyebrow">From the studio</span><h2>Custom pieces I’ve made</h2></div>
        <p>Every piece below began with a personal idea.</p></div>
      {gallery.length ? <div className="custom-gallery-grid">
        {gallery.map((entry) => <article className="custom-gallery-card" key={entry.id}>
          <img src={entry.images[0]} alt={entry.title} loading="lazy" />
          <div className="custom-gallery-copy"><span className="eyebrow">A custom creation</span><h3>{entry.title}</h3>
            <p>{entry.description}</p>
            {entry.images.length > 1 && <div className="custom-gallery-thumbs" aria-label={`More views of ${entry.title}`}>
              {entry.images.slice(1).map((url, index) => <img src={url} alt={`${entry.title}, view ${index + 2}`} loading="lazy" key={url} />)}
            </div>}</div>
        </article>)}
      </div> : <div className="custom-gallery-empty"><Heart size={25} /><p>The first custom creations will appear here soon. Your idea could be next.</p></div>}
    </section>
    <section className="page-wrap custom-orders-ending"><h2>Have something in mind?</h2><p>There’s no payment until we have agreed on your piece and its price.</p>
      <a className="stitch-button" href={instagramUrl} target="_blank" rel="noopener noreferrer">Start a conversation <ArrowRight size={16} /></a></section>
  </main>;
}
