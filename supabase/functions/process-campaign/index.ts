import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { encode as encodeBase64 } from "https://deno.land/std@0.168.0/encoding/base64.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Read campaign status with a single retry on failure. */
async function getCampaignStatus(
  campaignId: string,
  supabase: ReturnType<typeof createClient>
): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { data, error } = await supabase
        .from("campaigns")
        .select("status")
        .eq("id", campaignId)
        .maybeSingle();
      if (error) {
        console.warn(`[process-campaign] Status query error (attempt ${attempt + 1}):`, error.message);
        if (attempt === 0) { await new Promise((r) => setTimeout(r, 1000)); continue; }
        return "running"; // assume running to avoid false stop
      }
      return data?.status ?? "running";
    } catch (e) {
      console.warn(`[process-campaign] Status query exception (attempt ${attempt + 1}):`, e);
      if (attempt === 0) { await new Promise((r) => setTimeout(r, 1000)); continue; }
      return "running";
    }
  }
  return "running";
}

/** Interruptible sleep — checks campaign status every 3s. */
async function sleep(
  ms: number,
  campaignId: string,
  supabase: ReturnType<typeof createClient>
): Promise<"completed" | "interrupted"> {
  if (!ms || isNaN(ms) || ms <= 0) return "completed";
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const wait = Math.min(3000, end - Date.now());
    await new Promise((r) => setTimeout(r, wait));
    if (Date.now() >= end) break;
    const status = await getCampaignStatus(campaignId, supabase);
    if (status !== "running") {
      console.log(`[process-campaign] Sleep: status changed to '${status}'. Interrupting.`);
      return "interrupted";
    }
  }
  return "completed";
}

/**
 * Fire-and-forget self-invoke.
 * Uses AbortController to ensure the HTTP request is physically sent
 * without waiting for the response (which would take 25s+).
 * The new invocation runs independently server-side.
 */
async function selfInvoke(
  selfUrl: string,
  serviceRoleKey: string,
  campaignId: string,
  initialDelayMs = 0
): Promise<void> {
  // O gateway do Supabase (verify_jwt=true) rejeita Authorization com JWT service-role com 401.
  // Padrão que passa pelo gateway: anon key em ambos os headers. A função internamente segue
  // usando SUPABASE_SERVICE_ROLE_KEY para privilégio total no banco (via createClient no serve()).
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? serviceRoleKey;

  for (let attempt = 1; attempt <= 3; attempt++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 8000);
    try {
      const res = await fetch(selfUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${anonKey}`,
          "apikey": anonKey,
        },
        body: JSON.stringify({ campaignId, initialDelayMs }),
        signal: ac.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        console.log(`[process-campaign] Self-invoke sent successfully (attempt ${attempt}, status ${res.status}).`);
        return;
      }

      // Resposta veio mas com erro — não conta como sucesso. Loga e tenta de novo.
      const bodyText = await res.text().catch(() => "<no body>");
      console.warn(`[process-campaign] Self-invoke attempt ${attempt} got HTTP ${res.status}: ${bodyText.substring(0, 200)}`);
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1500));
    } catch (e) {
      clearTimeout(timer);
      if (e instanceof DOMException && e.name === "AbortError") {
        // AbortError após 8s = nova invocação está rodando do outro lado (esperado)
        console.log(`[process-campaign] Self-invoke request sent (aborted waiting for response, attempt ${attempt}).`);
        return;
      }
      console.warn(`[process-campaign] Self-invoke attempt ${attempt} failed:`, e);
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1500));
    }
  }
  console.error("[process-campaign] Self-invoke FAILED after 3 attempts. Frontend watchdog will recover.");
}

// ── Main processing loop ─────────────────────────────────────────────────────

async function runCampaign(
  campaignId: string,
  supabase: ReturnType<typeof createClient>,
  selfUrl: string,
  serviceRoleKey: string,
  initialDelayMs = 0
) {
  const startTime = Date.now();
  // Conservative timeout: 25s. Supabase free tier has 60s wall-clock limit.
  // This leaves 35s of buffer for the self-invoke + cleanup.
  const MAX_RUNTIME_MS = 25_000;

  console.log(`[process-campaign] Starting campaign ${campaignId} (max ${MAX_RUNTIME_MS / 1000}s, initialDelay=${Math.round(initialDelayMs / 1000)}s)`);

  const { data: campaign, error: campErr } = await supabase
    .from("campaigns")
    .select("id, message_text, image_url, message_type, delay_min, delay_max, workspace_id, status")
    .eq("id", campaignId)
    .maybeSingle();

  if (campErr) { console.error("[process-campaign] Campaign query error:", campErr.message); return; }
  if (!campaign) { console.error("[process-campaign] Campaign not found:", campaignId); return; }
  if (campaign.status !== "running") { console.log(`[process-campaign] Campaign status is '${campaign.status}', not running. Exiting.`); return; }

  // Reset dispatches stuck in "sending" from a previous crashed invocation
  const { data: stuckRows } = await supabase
    .from("dispatches")
    .update({ status: "pending" })
    .eq("campaign_id", campaignId)
    .eq("status", "sending")
    .select("id");
  if (stuckRows && stuckRows.length > 0) {
    console.log(`[process-campaign] Reset ${stuckRows.length} stuck 'sending' dispatch(es) to 'pending'.`);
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

  const uazapiHeaders = {
    "Content-Type": "application/json",
    "token": token,
    "apikey": token,
    "Authorization": `Bearer ${token}`,
  };

  const delayMin = campaign.delay_min ?? 8;
  const delayMax = campaign.delay_max ?? 25;

  let iteration = 0;
  let needsContinuation = false;
  let pendingDelayMs = 0;

  // Apply carry-over delay from previous invocation (ensures delay between dispatches is respected)
  if (initialDelayMs > 0) {
    console.log(`[process-campaign] Waiting ${Math.round(initialDelayMs / 1000)}s (carry-over delay from previous invocation).`);
    const sleepResult = await sleep(initialDelayMs, campaignId, supabase);
    if (sleepResult === "interrupted") {
      console.log("[process-campaign] Initial delay interrupted (pause/cancel).");
      return;
    }
  }

  while (true) {
    iteration++;

    // ── Timeout guard ── must fire BEFORE Supabase kills us
    if (Date.now() - startTime > MAX_RUNTIME_MS) {
      console.log(`[process-campaign] Timeout reached after ${iteration - 1} dispatch(es). Scheduling continuation.`);
      needsContinuation = true;
      break;
    }

    // Check campaign status
    const status = await getCampaignStatus(campaignId, supabase);
    if (status !== "running") {
      console.log(`[process-campaign] Campaign stopped (status=${status}). Exiting.`);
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

    if (dErr) {
      console.error("[process-campaign] Dispatches query error:", dErr.message);
      await new Promise((r) => setTimeout(r, 3000));
      continue;
    }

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

    console.log(`[process-campaign] #${iteration}: sending to ${contact.phone}`);

    // Blacklist check
    const { data: blacklisted } = await supabase.from("blacklist").select("id").eq("phone", contact.phone).limit(1);
    if (blacklisted && blacklisted.length > 0) {
      console.log(`[process-campaign] ${contact.phone} is blacklisted. Skipping.`);
      await supabase.from("dispatches").update({ status: "failed", error_message: "Número na blacklist", sent_at: new Date().toISOString() }).eq("id", dispatch.id);
      continue;
    }

    // Atomic claim: only one invocation can transition this dispatch from pending → sending.
    // If another invocation already claimed it (race), .select() returns 0 rows and we skip.
    const { data: claimed } = await supabase
      .from("dispatches")
      .update({ status: "sending" })
      .eq("id", dispatch.id)
      .eq("status", "pending")
      .select("id");

    if (!claimed || claimed.length === 0) {
      console.log(`[process-campaign] Dispatch ${dispatch.id} já foi reivindicado por outra invocação. Pulando.`);
      continue;
    }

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
        console.log(`[process-campaign] Sent text to ${contact.phone}`);
      } else if (msgType === "image" || msgType === "text_and_image") {
        if (!campaign.image_url) throw new Error("image_url não configurado para este tipo de mensagem");
        if (campaign.image_url.startsWith("blob:")) throw new Error("URL de imagem inválida (blob). Re-crie a campanha com uma nova imagem.");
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
        console.log(`[process-campaign] Sent image to ${contact.phone}`);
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

    // Peek se ainda há trabalho. Se não, pula o delay e deixa o topo do loop finalizar.
    const { count: pendingLeft } = await supabase
      .from("dispatches")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", campaignId)
      .eq("status", "pending");

    if (!pendingLeft) {
      console.log("[process-campaign] No more pending after this dispatch. Skipping delay; will finalize on next iteration.");
      continue;
    }

    // Delay between dispatches — but check timeout first
    const delayMs = (delayMin + Math.random() * (delayMax - delayMin)) * 1000;
    const timeLeft = MAX_RUNTIME_MS - (Date.now() - startTime);

    if (timeLeft < delayMs + 5000) {
      // Not enough time for full delay + next dispatch — carry delay to next invocation
      console.log(`[process-campaign] Not enough time for delay (${Math.round(delayMs / 1000)}s needed, ${Math.round(timeLeft / 1000)}s left). Carrying delay to next invocation.`);
      pendingDelayMs = delayMs;
      needsContinuation = true;
      break;
    }

    console.log(`[process-campaign] Waiting ${Math.round(delayMs / 1000)}s before next dispatch.`);
    const result = await sleep(delayMs, campaignId, supabase);
    if (result === "interrupted") {
      console.log("[process-campaign] Sleep interrupted (pause/cancel detected).");
      break;
    }
  }

  // If we need to continue, self-invoke a new invocation (passing pending delay)
  if (needsContinuation) {
    const finalStatus = await getCampaignStatus(campaignId, supabase);
    if (finalStatus === "running") {
      await selfInvoke(selfUrl, serviceRoleKey, campaignId, pendingDelayMs);
    }
  }

  console.log(`[process-campaign] Done. Dispatches processed this invocation: ${iteration - 1}`);
}

// ── HTTP Handler ─────────────────────────────────────────────────────────────

serve(async (req) => {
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
    let initialDelayMs = 0;
    try {
      const body = await req.json();
      campaignId = body.campaignId;
      initialDelayMs = typeof body.initialDelayMs === "number" ? body.initialDelayMs : 0;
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

    console.log(`[process-campaign] Invoked for campaignId=${campaignId} initialDelay=${Math.round(initialDelayMs / 1000)}s`);
    await runCampaign(campaignId, supabase, selfUrl, serviceRoleKey, initialDelayMs);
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
