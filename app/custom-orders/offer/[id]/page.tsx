import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import CustomOfferCheckout from "@/components/custom-offer-checkout";
import { loadDisplayMode } from "@/lib/site-mode";

export const metadata: Metadata = { title: "Your private custom offer | Campus Crochet",
  robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function PrivateCustomOfferPage({ params }: { params: Promise<{ id: string }> }) {
  if (await loadDisplayMode() === "poll") redirect("/vote");
  const { id } = await params;
  const nonce = (await headers()).get("x-nonce") || undefined;
  return <CustomOfferCheckout id={id} nonce={nonce} />;
}
