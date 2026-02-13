import { useState, useRef, useCallback, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import * as uazapi from "@/services/uazapi";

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

interface CampaignData {
  id: string;
  message_text: string | null;
  image_url: string | null;
  message_type: string | null;
  delay_min: number;
  delay_max: number;
  status: string;
}

export function useDispatchEngine(campaignId: string | undefined) {
  const [running, setRunning] = useState(false);
  const [currentPhone, setCurrentPhone] = useState("");
  const [countdown, setCountdown] = useState(0);
  const [logs, setLogs] = useState<DispatchLogEntry[]>([]);
  const [stats, setStats] = useState<DispatchStats>({ sent: 0, delivered: 0, failed: 0, pending: 0, total: 0 });
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [campaignStatus, setCampaignStatus] = useState("draft");

  const pauseRef = useRef(false);
  const cancelRef = useRef(false);
  const runningRef = useRef(false);
  const elapsedRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const addLog = useCallback((entry: DispatchLogEntry) => {
    setLogs((prev) => {
      const next = [entry, ...prev];
      return next.slice(0, 100);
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
      else if (d.status === "delivered") s.delivered++;
      else if (d.status === "read") s.delivered++;
      else if (d.status === "failed") s.failed++;
      else if (d.status === "pending") s.pending++;
    });
    setStats(s);
  }, [campaignId]);

  // Subscribe to realtime dispatch changes
  useEffect(() => {
    if (!campaignId) return;
    refreshStats();

    const channel = supabase
      .channel(`dispatches-${campaignId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "dispatches", filter: `campaign_id=eq.${campaignId}` },
        () => { refreshStats(); }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [campaignId, refreshStats]);

  // Elapsed timer
  useEffect(() => {
    if (running) {
      elapsedRef.current = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    } else if (elapsedRef.current) {
      clearInterval(elapsedRef.current);
    }
    return () => { if (elapsedRef.current) clearInterval(elapsedRef.current); };
  }, [running]);

  const sleep = (ms: number) => new Promise<void>((resolve) => {
    const interval = 1000;
    let remaining = ms;
    const tick = () => {
      if (remaining <= 0 || pauseRef.current || cancelRef.current) {
        setCountdown(0);
        resolve();
        return;
      }
      setCountdown(Math.ceil(remaining / 1000));
      remaining -= interval;
      setTimeout(tick, interval);
    };
    tick();
  });

  const startEngine = useCallback(async () => {
    if (!campaignId || runningRef.current) return;

    runningRef.current = true;
    pauseRef.current = false;
    cancelRef.current = false;
    setRunning(true);
    setCampaignStatus("running");

    await supabase.from("campaigns").update({ status: "running", started_at: new Date().toISOString() }).eq("id", campaignId);

    // Get campaign data
    const { data: campaign } = await supabase
      .from("campaigns")
      .select("id, message_text, image_url, message_type, delay_min, delay_max, status")
      .eq("id", campaignId)
      .single();

    if (!campaign) { runningRef.current = false; setRunning(false); return; }

    // Process loop
    while (true) {
      if (cancelRef.current) break;
      if (pauseRef.current) {
        runningRef.current = false;
        setRunning(false);
        return;
      }

      // Get next pending dispatch with contact info
      const { data: dispatches } = await supabase
        .from("dispatches")
        .select("id, contact_id, attempts, contacts(phone, name, custom_fields)")
        .eq("campaign_id", campaignId)
        .eq("status", "pending")
        .order("id")
        .limit(1);

      if (!dispatches || dispatches.length === 0) break;

      const dispatch = dispatches[0];
      const contact = dispatch.contacts as unknown as { phone: string; name: string | null; custom_fields: Record<string, string> | null } | null;

      if (!contact) {
        await supabase.from("dispatches").update({ status: "failed", error_message: "Contato não encontrado" }).eq("id", dispatch.id);
        continue;
      }

      // Check blacklist before sending
      const { data: blacklisted } = await supabase
        .from("blacklist")
        .select("id")
        .eq("phone", contact.phone)
        .limit(1);

      if (blacklisted && blacklisted.length > 0) {
        await supabase.from("dispatches").update({ status: "failed", error_message: "Número na blacklist" }).eq("id", dispatch.id);
        addLog({ id: dispatch.id, timestamp: new Date(), phone: contact.phone, contactName: contact.name || "", status: "failed", error: "Blacklist" });
        await refreshStats();
        continue;
      }

      // Update to sending
      await supabase.from("dispatches").update({ status: "sending" }).eq("id", dispatch.id);
      setCurrentPhone(contact.phone);

      addLog({
        id: dispatch.id,
        timestamp: new Date(),
        phone: contact.phone,
        contactName: contact.name || "",
        status: "sending",
      });

      // Prepare message with variable substitution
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
        } else if (msgType === "image") {
          await uazapi.sendImage(contact.phone, campaign.image_url || "", text);
        } else {
          // text_and_image
          await uazapi.sendImage(contact.phone, campaign.image_url || "", text);
        }

        await supabase.from("dispatches").update({
          status: "sent",
          sent_at: new Date().toISOString(),
          attempts: (dispatch.attempts || 0) + 1,
        }).eq("id", dispatch.id);

        addLog({
          id: dispatch.id,
          timestamp: new Date(),
          phone: contact.phone,
          contactName: contact.name || "",
          status: "sent",
        });
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : "Erro desconhecido";
        const newAttempts = (dispatch.attempts || 0) + 1;

        if (newAttempts >= 3) {
          await supabase.from("dispatches").update({
            status: "failed",
            error_message: errorMsg,
            attempts: newAttempts,
          }).eq("id", dispatch.id);
        } else {
          await supabase.from("dispatches").update({
            status: "pending",
            error_message: errorMsg,
            attempts: newAttempts,
          }).eq("id", dispatch.id);
        }

        addLog({
          id: dispatch.id,
          timestamp: new Date(),
          phone: contact.phone,
          contactName: contact.name || "",
          status: "failed",
          error: errorMsg,
        });
      }

      await refreshStats();

      // Random delay
      if (!cancelRef.current && !pauseRef.current) {
        const delayMs = (campaign.delay_min + Math.random() * (campaign.delay_max - campaign.delay_min)) * 1000;
        await sleep(delayMs);
      }
    }

    // Done
    if (cancelRef.current) {
      await supabase.from("dispatches").update({ status: "failed", error_message: "Cancelado" }).eq("campaign_id", campaignId).eq("status", "pending");
      await supabase.from("campaigns").update({ status: "cancelled" }).eq("id", campaignId);
      setCampaignStatus("cancelled");
    } else {
      await supabase.from("campaigns").update({ status: "completed", completed_at: new Date().toISOString() }).eq("id", campaignId);
      setCampaignStatus("completed");
    }

    setCurrentPhone("");
    setCountdown(0);
    runningRef.current = false;
    setRunning(false);
    await refreshStats();
  }, [campaignId, addLog, refreshStats]);

  const pause = useCallback(async () => {
    pauseRef.current = true;
    if (campaignId) {
      await supabase.from("campaigns").update({ status: "paused" }).eq("id", campaignId);
    }
    setCampaignStatus("paused");
    setRunning(false);
    runningRef.current = false;
  }, [campaignId]);

  const resume = useCallback(() => {
    startEngine();
  }, [startEngine]);

  const cancel = useCallback(() => {
    cancelRef.current = true;
  }, []);

  return {
    running,
    campaignStatus,
    setCampaignStatus,
    currentPhone,
    countdown,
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
