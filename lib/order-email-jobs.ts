import "server-only";
import { adminDatabase } from "./supabase-admin";
import { OrderEmailOrder } from "./order-email";
import { sendOrderEmail } from "./resend";
import { loadEmailTemplate } from "./order-email-template-store";

type EmailJob = {
  id: string;
  event_key: string;
  kind: string;
  recipient: string;
  payload: OrderEmailOrder;
};

export async function dispatchOrderEmails(limit = 10) {
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) return { sent: 0, pendingConfiguration: true };
  const db = adminDatabase();
  const repair = await db.rpc("shop_repair_order_emails");
  if (repair.error) throw repair.error;
  const { data, error } = await db.rpc("shop_claim_order_emails", { p_limit: limit });
  if (error) throw error;
  let sent = 0;
  for (const job of (data || []) as EmailJob[]) {
    // Stay safe if the app deploys before the database migration: never send
    // a previously queued completion message.
    if (job.kind !== "order_confirmation") continue;
    try {
      const payload = { ...job.payload, registeredEmail: job.recipient };
      const { template } = await loadEmailTemplate(payload.customTimeline ? "custom_confirmation" : "confirmation");
      const providerId = await sendOrderEmail(payload, job.event_key, template);
      const { error: updateError } = await db.from("notification_jobs")
        .update({ status: "sent", sent_at: new Date().toISOString(), provider_id: providerId, last_error: null })
        .eq("id", job.id).eq("status", "sending");
      if (updateError) throw updateError;
      sent++;
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 500) : "Email send failed.";
      await db.from("notification_jobs").update({
        status: "failed",
        last_error: message,
        next_attempt_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      }).eq("id", job.id).eq("status", "sending");
      console.error(`Order email ${job.event_key}: ${message}`);
    }
  }
  return { sent, pendingConfiguration: false };
}
