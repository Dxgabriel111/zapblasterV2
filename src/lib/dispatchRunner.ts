import { supabase } from "@/integrations/supabase/client";
import * as uazapi from "@/services/uazapi";

// Module-level singleton: tracks which campaign IDs are currently dispatching
// Shared across all hook/component instances in the same browser tab
export const runningCampaigns = new Set<string>();

export async function startCampaignDispatch(campaignId: string): Promise<void> {
  if (runningCampaigns.has(campaignId)) return;
  runningCampaigns.add(campaignId);

  try {
    await supabase
      .from("campaigns")
      .update({ status: "running", started_at: new Date().toISOString() })
      .eq("id", campaignId);

    const { data: campaign } = await supabase
      .from("campaigns")
      .select("id, message_text, image_url, message_type, delay_min, delay_max")
      .eq("id", campaignId)
      .single();

    if (!campaign) return;

    while (true) {
      // Respect pause/cancel set from DB
      const { data: current } = await supabase
        .from("campaigns")
        .select("status")
        .eq("id", campaignId)
        .single();

      if (!current || current.status === "cancelled" || current.status === "paused") break;

      const { data: dispatches } = await supabase
        .from("dispatches")
        .select("id, contact_id, attempts, contacts(phone, name, custom_fields)")
        .eq("campaign_id", campaignId)
        .eq("status", "pending")
        .order("id")
        .limit(1);

      if (!dispatches || dispatches.length === 0) break;

      const dispatch = dispatches[0];
      const contact = dispatch.contacts as {
        phone: string;
        name: string | null;
        custom_fields: Record<string, string> | null;
      } | null;

      if (!contact) {
        await supabase
          .from("dispatches")
          .update({ status: "failed", error_message: "Contato não encontrado" })
          .eq("id", dispatch.id);
        continue;
      }

      // Blacklist check
      const { data: blacklisted } = await supabase
        .from("blacklist")
        .select("id")
        .eq("phone", contact.phone)
        .limit(1);

      if (blacklisted && blacklisted.length > 0) {
        await supabase
          .from("dispatches")
          .update({ status: "failed", error_message: "Número na blacklist" })
          .eq("id", dispatch.id);
        continue;
      }

      await supabase.from("dispatches").update({ status: "sending" }).eq("id", dispatch.id);

      let text = campaign.message_text || "";
      text = text
        .replace(/\{nome\}/g, contact.name || "")
        .replace(/\{phone\}/g, contact.phone)
        .replace(/\{empresa\}/g, contact.custom_fields?.empresa || "")
        .replace(/\{cidade\}/g, contact.custom_fields?.cidade || "");

      try {
        const msgType = campaign.message_type || "text";
        if (msgType === "text") {
          await uazapi.sendText(contact.phone, text);
        } else {
          await uazapi.sendImage(contact.phone, campaign.image_url || "", text);
        }

        await supabase
          .from("dispatches")
          .update({
            status: "sent",
            sent_at: new Date().toISOString(),
            attempts: (dispatch.attempts || 0) + 1,
          })
          .eq("id", dispatch.id);
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : "Erro desconhecido";
        const newAttempts = (dispatch.attempts || 0) + 1;
        await supabase
          .from("dispatches")
          .update({
            status: newAttempts >= 3 ? "failed" : "pending",
            error_message: errorMsg,
            attempts: newAttempts,
          })
          .eq("id", dispatch.id);
      }

      // Random delay between messages
      const delayMs =
        (campaign.delay_min + Math.random() * (campaign.delay_max - campaign.delay_min)) * 1000;
      await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
    }

    // Mark completed only if not cancelled/paused by user
    const { data: finalState } = await supabase
      .from("campaigns")
      .select("status")
      .eq("id", campaignId)
      .single();

    if (finalState && finalState.status === "running") {
      await supabase
        .from("campaigns")
        .update({ status: "completed", completed_at: new Date().toISOString() })
        .eq("id", campaignId);
    }
  } finally {
    runningCampaigns.delete(campaignId);
  }
}
