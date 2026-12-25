import { validImage } from "./image-url";

export type CustomOfferInput = {
  customerEmail: string;
  name: string;
  description: string;
  timeline: string;
  pricePaise: number;
};

export type GalleryInput = {
  title: string;
  description: string;
  images: string[];
  permissionConfirmed: boolean;
  published: boolean;
};

export function canAccessOffer(customerEmail: string, signedInEmail: string | undefined) {
  return !!signedInEmail && customerEmail.trim().toLowerCase() === signedInEmail.trim().toLowerCase();
}

function field(value: unknown, label: string, min: number, max: number) {
  const text = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (text.length < min || text.length > max || /[\x00-\x1f\x7f]/.test(text))
    throw Error(`Enter a valid ${label}.`);
  return text;
}

export function parseCustomOfferInput(value: unknown): CustomOfferInput {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const customerEmail = field(input.email, "customer Google email", 5, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) throw Error("Enter a valid customer Google email.");
  const name = field(input.name, "item name", 3, 100);
  const description = field(input.description, "agreed item description", 10, 3000);
  const timeline = field(input.timeline, "making timeline", 3, 160);
  if (!Number.isInteger(input.price) || (input.price as number) < 1 || (input.price as number) > 100000)
    throw Error("Enter a whole-rupee price between ₹1 and ₹100,000.");
  return { customerEmail, name, description, timeline, pricePaise: (input.price as number) * 100 };
}

export function parseGalleryInput(value: unknown): GalleryInput {
  const input = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const title = field(input.title, "gallery title", 3, 100);
  const description = field(input.description, "gallery description", 10, 1000);
  const images = input.images;
  if (!Array.isArray(images) || images.length < 1 || images.length > 8 || !images.every(validImage))
    throw Error("Add one to eight finished photos uploaded to Supabase.");
  const permissionConfirmed = input.permissionConfirmed === true;
  const published = input.published === true;
  if (published && !permissionConfirmed) throw Error("Confirm permission before publishing this custom piece.");
  return { title, description, images, permissionConfirmed, published };
}
