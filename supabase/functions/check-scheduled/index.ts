import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? serviceRoleKey;
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const now = new Date().toISOString();
    console.log(`[check-scheduled] Checking for due campaigns at ${now}`);

    const { data: dueCampaigns, error } = await supabase
      .from("campaigns")
      .select("id, name")
      .eq("status", "scheduled")
      .lte("scheduled_at", now);

    if (error) {
      console.error("[check-scheduled] Query error:", error.message);
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!dueCampaigns || dueCampaigns.length === 0) {
      console.log("[check-scheduled] No due campaigns.");
      return new Response(JSON.stringify({ ok: true, fired: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log(`[check-scheduled] Found ${dueCampaigns.length} due campaign(s).`);

    let fired = 0;
    for (const campaign of dueCampaigns) {
      // Mark as running
      const { error: updateErr } = await supabase
        .from("campaigns")
        .update({ status: "running", started_at: new Date().toISOString() })
        .eq("id", campaign.id)
        .eq("status", "scheduled"); // guard: only update if still scheduled

      if (updateErr) {
        console.error(`[check-scheduled] Failed to update campaign ${campaign.id}:`, updateErr.message);
        continue;
      }

      // Invoke process-campaign (fire-and-forget). Gateway exige anon key — service_role JWT é
      // rejeitado com 401 no gateway HTTP, mesmo com verify_jwt=true aceitando JWTs válidos.
      fetch(`${supabaseUrl}/functions/v1/process-campaign`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${anonKey}`,
          "apikey": anonKey,
        },
        body: JSON.stringify({ campaignId: campaign.id }),
      }).catch((e) => console.error(`[check-scheduled] Failed to invoke process-campaign for ${campaign.id}:`, e));

      fired++;
      console.log(`[check-scheduled] Fired campaign ${campaign.id} ("${campaign.name}")`);
    }

    return new Response(JSON.stringify({ ok: true, fired }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[check-scheduled] Unhandled error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
