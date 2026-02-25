import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { encode as encodeBase64 } from "https://deno.land/std@0.168.0/encoding/base64.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

async function sleep(
  ms: number,
  campaignId: string,
  supabase: ReturnType<typeof createClient>
): Promise<"completed" | "interrupted"> {
  if (!ms || isNaN(ms) || ms <= 0) return "completed";
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const wait = Math.min(2000, end - Date.now());
    await new Promise((r) => setTimeout(r, wait));
    if (Date.now() >= end) break;
    const { data: camp } = await supabase
      .from("campaigns")
      .select("status")
      .eq("id", campaignId)
      .maybeSingle();
    if (camp?.status !== "running") return "interrupted";
  }
  return "completed";
}

async function runCampaign(
  campaignId: string,
  supabase: ReturnType<typeof createClient>,
  selfUrl: string,
  serviceRoleKey: string
) {
  const startTime = Date.now();
  const MAX_RUNTIME_MS = 100_000; // 100s — safe buffer before Supabase's 150s wall-clock limit

  console.log(`[process-campaign] Starting campaign ${campaignId}`);

  const { data: campaign, error: campErr } = await supabase
    .from("campaigns")
    .select("id, message_text, image_url, message_type, delay_min, delay_max, workspace_id, status")
    .eq("id", campaignId)
    .maybeSingle();

  if (campErr) { console.error("[process-campaign] Campaign query error:", campErr.message); return; }
  if (!campaign) { console.error("[process-campaign] Campaign not found:", campaignId); return; }
  if (campaign.status !== "running") { console.log(`[process-campaign] Campaign status is '${campaign.status}', not running. Exiting.`); return; }

  // Reset dispatches stuck in "sending" from a previous crashed/timed-out invocation
  const { count: stuckCount } = await supabase
    .from("dispatches")
    .update({ status: "pending" })
    .eq("campaign_id", campaignId)
    .eq("status", "sending")
    .select("id", { count: "exact", head: true });
  if (stuckCount && stuckCount > 0) {
    console.log(`[process-campaign] Reset ${stuckCount} stuck 'sending' dispatch(es) to 'pending'.`);
  }

  console.log(`[process-campaign] Campaign found. workspace_id=${campaign.workspace_id}`);

  const { data: workspace, error: wsErr } = await supabase
    .from("workspaces")
    .select("uazapi_base_url, uazapi_api_key")
    .eq("id", campaign.workspace_id)
    .maybeSingle();

  if (wsErr) { console.error("[process-campaign] Workspace query error:", wsErr.message); return; }
  if (!workspace?.uazapi_base_url || !workspace?.uazapi_api_key) {
    console.error("[process-campaign] Uazapi credentials not configured for workspace", campaign.workspace_id);
    await supabase.from("campaigns").update({ status: "cancelled" }).eq("id", campaignId);
    return;
  }

  let baseUrl = workspace.uazapi_base_url.replace(/\/$/, "");
  if (!baseUrl.startsWith("http://") && !baseUrl.startsWith("https://")) baseUrl = `https://${baseUrl}`;
  const token = workspace.uazapi_api_key;

  console.log(`[process-campaign] Uazapi baseUrl=${baseUrl}`);

  const uazapiHeaders = {
    "Content-Type": "application/json",
    "token": token,
    "apikey": token,
    "Authorization": `Bearer ${token}`,
  };

  const delayMin = campaign.delay_min ?? 8;
  const delayMax = campaign.delay_max ?? 25;

  let iteration = 0;

  while (true) {
    iteration++;

    // Timeout guard
    if (Date.now() - startTime > MAX_RUNTIME_MS) {
      console.log(`[process-campaign] Approaching timeout after ${iteration} iterations. Self-invoking continuation.`);
      const { data: currentCamp } = await supabase.from("campaigns").select("status").eq("id", campaignId).maybeSingle();
      if (currentCamp?.status === "running") {
        // Await with AbortSignal — ensures the HTTP request is physically sent before this
        // invocation exits. The new invocation runs independently server-side even after abort.
        const ac = new AbortController();
        const abortTimer = setTimeout(() => ac.abort(), 6000);
        try {
          await fetch(selfUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${serviceRoleKey}`,
              "apikey": serviceRoleKey,
            },
            body: JSON.stringify({ campaignId }),
            signal: ac.signal,
          });
        } catch (_e) {
          // AbortError after 6s is expected — the new invocation is running server-side
        } finally {
          clearTimeout(abortTimer);
        }
        console.log(`[process-campaign] Self-invoke dispatched for campaign ${campaignId}.`);
      }
      break;
    }

    // Check campaign status
    const { data: currentCamp } = await supabase.from("campaigns").select("status").eq("id", campaignId).maybeSingle();
    if (!currentCamp || currentCamp.status !== "running") {
      console.log(`[process-campaign] Campaign stopped (status=${currentCamp?.status}). Exiting loop.`);
      break;
    }

    // Get next pending dispatch
    const { data: dispatches, error: dErr } = await supabase
      .from("dispatches")
      .select("id, contact_id, attempts, contacts(phone, name, custom_fields)")
      .eq("campaign_id", campaignId)
      .eq("status", "pending")
      .order("id")
      .limit(1);

    if (dErr) { console.error("[process-campaign] Dispatches query error:", dErr.message); break; }

    if (!dispatches || dispatches.length === 0) {
      console.log("[process-campaign] No more pending dispatches. Marking campaign completed.");
      await supabase.from("campaigns").update({ status: "completed", completed_at: new Date().toISOString() }).eq("id", campaignId);
      break;
    }

    const dispatch = dispatches[0];
    const contact = dispatch.contacts as { phone: string; name: string | null; custom_fields: Record<string, string> | null } | null;

    if (!contact) {
      await supabase.from("dispatches").update({ status: "failed", error_message: "Contato não encontrado", sent_at: new Date().toISOString() }).eq("id", dispatch.id);
      continue;
    }

    console.log(`[process-campaign] Iteration ${iteration}: sending to ${contact.phone}`);

    // Blacklist check
    const { data: blacklisted } = await supabase.from("blacklist").select("id").eq("phone", contact.phone).limit(1);
    if (blacklisted && blacklisted.length > 0) {
      console.log(`[process-campaign] ${contact.phone} is blacklisted. Skipping.`);
      await supabase.from("dispatches").update({ status: "failed", error_message: "Número na blacklist", sent_at: new Date().toISOString() }).eq("id", dispatch.id);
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
        const res = await fetch(`${baseUrl}/send/text`, {
          method: "POST",
          headers: uazapiHeaders,
          body: JSON.stringify({ number: contact.phone, text }),
        });
        const resText = await res.text();
        if (!res.ok) throw new Error(`Uazapi ${res.status}: ${resText}`);
        console.log(`[process-campaign] Sent text to ${contact.phone}. Response: ${resText.substring(0, 100)}`);
      } else if (msgType === "image" || msgType === "text_and_image") {
        if (!campaign.image_url) throw new Error("image_url não configurado para este tipo de mensagem");
        if (campaign.image_url.startsWith("blob:")) throw new Error("URL de imagem inválida (blob). Re-crie a campanha com uma nova imagem.");
        console.log(`[process-campaign] Downloading image from ${campaign.image_url}`);
        const imgRes = await fetch(campaign.image_url);
        if (!imgRes.ok) throw new Error(`Falha ao baixar imagem: ${imgRes.status}`);
        const bytes = new Uint8Array(await imgRes.arrayBuffer());
        const base64 = encodeBase64(bytes);
        const body: Record<string, unknown> = { number: contact.phone, type: "image", file: base64 };
        if (text) body.text = text;
        const res = await fetch(`${baseUrl}/send/media`, {
          method: "POST",
          headers: uazapiHeaders,
          body: JSON.stringify(body),
        });
        const resText = await res.text();
        if (!res.ok) throw new Error(`Uazapi ${res.status}: ${resText}`);
        console.log(`[process-campaign] Sent image to ${contact.phone}. Response: ${resText.substring(0, 100)}`);
      } else {
        throw new Error(`Tipo de mensagem desconhecido: ${msgType}`);
      }

      await supabase.from("dispatches").update({
        status: "sent",
        sent_at: new Date().toISOString(),
        attempts: (dispatch.attempts || 0) + 1,
      }).eq("id", dispatch.id);

    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : "Erro desconhecido";
      console.error(`[process-campaign] Failed to send to ${contact.phone}:`, errorMsg);
      const newAttempts = (dispatch.attempts || 0) + 1;
      await supabase.from("dispatches").update({
        status: newAttempts >= 3 ? "failed" : "pending",
        error_message: errorMsg,
        attempts: newAttempts,
        ...(newAttempts >= 3 ? { sent_at: new Date().toISOString() } : {}),
      }).eq("id", dispatch.id);
    }

    const delayMs = (delayMin + Math.random() * (delayMax - delayMin)) * 1000;
    console.log(`[process-campaign] Waiting ${Math.round(delayMs / 1000)}s before next dispatch.`);
    const result = await sleep(delayMs, campaignId, supabase);
    if (result === "interrupted") {
      console.log("[process-campaign] Sleep interrupted (pause/cancel detected).");
      break;
    }
  }

  console.log(`[process-campaign] Done. Total iterations: ${iteration}`);
}

serve(async (req) => {
  console.log(`[process-campaign] Request received: ${req.method}`);

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const selfUrl = `${supabaseUrl}/functions/v1/process-campaign`;

    let campaignId: string | undefined;
    try {
      const body = await req.json();
      campaignId = body.campaignId;
    } catch (_e) {
      return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!campaignId) {
      return new Response(JSON.stringify({ error: "campaignId is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log(`[process-campaign] Invoked for campaignId=${campaignId}`);

    // Run synchronously so logs appear in the dashboard
    await runCampaign(campaignId, supabase, selfUrl, serviceRoleKey);

    console.log(`[process-campaign] Handler completed for campaignId=${campaignId}`);

    return new Response(JSON.stringify({ ok: true, campaignId }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[process-campaign] Unhandled handler error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
