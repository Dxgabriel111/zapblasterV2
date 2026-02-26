import { useState, useRef, useCallback, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface DispatchLogEntry {
  id: string;
  timestamp: Date;
  phone: string;
  contactName: string;
  status: "sent" | "failed" | "sending";
  error?: string;
}

export interface DispatchStats {
  sent: number;
  delivered: number;
  failed: number;
  pending: number;
  total: number;
}

export function useDispatchEngine(campaignId: string | undefined) {
  const [currentPhone, setCurrentPhone] = useState("");
  const [logs, setLogs] = useState<DispatchLogEntry[]>([]);
  const [stats, setStats] = useState<DispatchStats>({ sent: 0, delivered: 0, failed: 0, pending: 0, total: 0 });
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [campaignStatus, setCampaignStatus] = useState("draft");

  // Map from dispatch.id → { phone, name } — pre-loaded to enrich real-time log entries
  const contactMapRef = useRef<Map<string, { phone: string; name: string }>>(new Map());
  const elapsedRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const running = campaignStatus === "running";

  // Elapsed timer — driven by campaignStatus
  useEffect(() => {
    if (running) {
      elapsedRef.current = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    } else {
      if (elapsedRef.current) clearInterval(elapsedRef.current);
    }
    return () => { if (elapsedRef.current) clearInterval(elapsedRef.current); };
  }, [running]);

  const addLog = useCallback((entry: DispatchLogEntry) => {
    setLogs((prev) => {
      const filtered = prev.filter((l) => l.id !== entry.id);
      return [entry, ...filtered].slice(0, 100);
    });
  }, []);

  const refreshStats = useCallback(async () => {
    if (!campaignId) return;
    const { data } = await supabase
      .from("dispatches")
      .select("status")
      .eq("campaign_id", campaignId);

    if (!data) return;
    const s: DispatchStats = { sent: 0, delivered: 0, failed: 0, pending: 0, total: data.length };
    data.forEach((d) => {
      if (d.status === "sent" || d.status === "sending") s.sent++;
      else if (d.status === "delivered" || d.status === "read") s.delivered++;
      else if (d.status === "failed") s.failed++;
      else if (d.status === "pending") s.pending++;
    });
    setStats(s);
  }, [campaignId]);

  // Load existing sent/failed dispatches into the log from DB (fallback for missed real-time events)
  const loadLogs = useCallback(async () => {
    if (!campaignId) return;
    const { data } = await supabase
      .from("dispatches")
      .select("id, status, error_message, sent_at, contacts(phone, name)")
      .eq("campaign_id", campaignId)
      .in("status", ["sent", "failed", "sending"])
      .order("sent_at", { ascending: false, nullsFirst: false })
      .limit(100);

    if (!data) return;
    data.forEach((d) => {
      const c = d.contacts as { phone: string; name: string | null } | null;
      if (c) {
        // Also update the contact map while we're at it
        contactMapRef.current.set(d.id, { phone: c.phone, name: c.name || "" });
        addLog({
          id: d.id,
          timestamp: d.sent_at ? new Date(d.sent_at) : new Date(),
          phone: c.phone,
          contactName: c.name || "",
          status: d.status as "sent" | "failed" | "sending",
          error: d.error_message || undefined,
        });
      }
    });
  }, [campaignId, addLog]);

  // Load logs on mount + pre-populate contact map
  useEffect(() => {
    if (!campaignId) return;
    // Load all dispatches for contact map
    supabase
      .from("dispatches")
      .select("id, contacts(phone, name)")
      .eq("campaign_id", campaignId)
      .then(({ data }) => {
        if (!data) return;
        data.forEach((d) => {
          const c = d.contacts as { phone: string; name: string | null } | null;
          if (c) contactMapRef.current.set(d.id, { phone: c.phone, name: c.name || "" });
        });
      });
    // Load existing completed dispatches into log
    loadLogs();
  }, [campaignId, loadLogs]);

  // Poll logs + campaign status while running (every 5s) as fallback if real-time events are missed
  useEffect(() => {
    if (!running || !campaignId) return;
    const interval = setInterval(async () => {
      loadLogs();
      refreshStats();
      // Check if campaign status changed server-side (e.g., completed by Edge Function)
      const { data } = await supabase
        .from("campaigns")
        .select("status")
        .eq("id", campaignId)
        .maybeSingle();
      if (data && data.status !== "running") {
        setCampaignStatus(data.status);
        setCurrentPhone("");
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [running, campaignId, loadLogs, refreshStats]);

  // ── Watchdog: re-invoke Edge Function if campaign appears stalled ──
  // Tracks "sent+failed" count. If it hasn't changed for 60s while running,
  // the Edge Function likely died. Re-invoke to resume the chain.
  const lastActivityRef = useRef<{ count: number; time: number }>({ count: 0, time: Date.now() });
  useEffect(() => {
    if (!running || !campaignId) return;
    const STALL_THRESHOLD_MS = 60_000; // 60 seconds without progress
    const interval = setInterval(async () => {
      const processed = stats.sent + stats.failed;
      const now = Date.now();
      if (processed !== lastActivityRef.current.count) {
        // Progress detected — reset timer
        lastActivityRef.current = { count: processed, time: now };
      } else if (now - lastActivityRef.current.time > STALL_THRESHOLD_MS) {
        // Stalled — check DB to confirm still running, then re-invoke
        const { data } = await supabase
          .from("campaigns")
          .select("status")
          .eq("id", campaignId)
          .maybeSingle();
        if (data?.status === "running") {
          console.warn("[watchdog] Campaign stalled. Re-invoking Edge Function.");
          supabase.functions
            .invoke("process-campaign", { body: { campaignId } })
            .catch(console.error);
          lastActivityRef.current = { count: processed, time: now }; // reset to avoid spam
        }
      }
    }, 10_000); // check every 10s
    return () => clearInterval(interval);
  }, [running, campaignId, stats.sent, stats.failed]);

  // Real-time: dispatch updates → stats + log
  useEffect(() => {
    if (!campaignId) return;
    refreshStats();

    const channel = supabase
      .channel(`dispatches-${campaignId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "dispatches", filter: `campaign_id=eq.${campaignId}` },
        (payload) => {
          refreshStats();
          const row = payload.new as { id: string; status: string; error_message?: string | null };
          const contact = contactMapRef.current.get(row.id) ?? { phone: "—", name: "" };

          if (row.status === "sending") setCurrentPhone(contact.phone);

          if (["sent", "failed", "sending"].includes(row.status)) {
            addLog({
              id: row.id,
              timestamp: new Date(),
              phone: contact.phone,
              contactName: contact.name,
              status: row.status as "sent" | "failed" | "sending",
              error: row.error_message || undefined,
            });
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [campaignId, refreshStats, addLog]);

  // Real-time: campaign status changes
  useEffect(() => {
    if (!campaignId) return;
    const channel = supabase
      .channel(`campaign-status-${campaignId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "campaigns", filter: `id=eq.${campaignId}` },
        (payload) => {
          const row = payload.new as { status: string };
          setCampaignStatus(row.status);
          if (row.status !== "running") setCurrentPhone("");
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [campaignId]);

  // Invoke the Edge Function (fire-and-forget — processing runs server-side)
  const invokeEdgeFunction = useCallback((id: string) => {
    supabase.functions
      .invoke("process-campaign", { body: { campaignId: id } })
      .catch((err) => console.error("[dispatch] Edge Function error:", err));
  }, []);

  // Start: update DB to running, invoke Edge Function
  const startEngine = useCallback(async () => {
    if (!campaignId) return;
    await supabase
      .from("campaigns")
      .update({ status: "running", started_at: new Date().toISOString() })
      .eq("id", campaignId);
    setCampaignStatus("running");
    invokeEdgeFunction(campaignId);
  }, [campaignId, invokeEdgeFunction]);

  // Pause: update DB — the Edge Function detects this on next iteration and stops
  const pause = useCallback(async () => {
    if (!campaignId) return;
    await supabase.from("campaigns").update({ status: "paused" }).eq("id", campaignId);
    setCampaignStatus("paused");
    setCurrentPhone("");
  }, [campaignId]);

  // Resume: update DB back to running, invoke Edge Function again
  const resume = useCallback(async () => {
    if (!campaignId) return;
    await supabase.from("campaigns").update({ status: "running" }).eq("id", campaignId);
    setCampaignStatus("running");
    invokeEdgeFunction(campaignId);
  }, [campaignId, invokeEdgeFunction]);

  // Cancel: update DB + mark all pending/sending dispatches as failed
  const cancel = useCallback(async () => {
    if (!campaignId) return;
    await supabase.from("campaigns").update({ status: "cancelled" }).eq("id", campaignId);
    await supabase
      .from("dispatches")
      .update({ status: "failed", error_message: "Cancelado", sent_at: new Date().toISOString() })
      .eq("campaign_id", campaignId)
      .in("status", ["pending", "sending"]);
    setCampaignStatus("cancelled");
    setCurrentPhone("");
    await refreshStats();
    await loadLogs();
  }, [campaignId, refreshStats, loadLogs]);

  return {
    running,
    campaignStatus,
    setCampaignStatus,
    currentPhone,
    countdown: 0, // tracked server-side; not exposed to frontend
    logs,
    stats,
    elapsedSeconds,
    startEngine,
    pause,
    resume,
    cancel,
    refreshStats,
  };
}
