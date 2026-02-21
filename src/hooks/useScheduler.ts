import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Global scheduler — mounted in AppLayout so it runs on every page.
 * When the browser is open, calls the check-scheduled Edge Function every 60s.
 * When the browser is closed, pg_cron handles it server-side (see migration).
 */
export function useScheduler(workspaceId: string | null) {
  useEffect(() => {
    if (!workspaceId) return;

    const checkAndFire = () => {
      supabase.functions
        .invoke("check-scheduled", { body: {} })
        .catch(console.error);
    };

    // Fire immediately on mount, then every 60s
    checkAndFire();
    const interval = setInterval(checkAndFire, 60_000);
    return () => clearInterval(interval);
  }, [workspaceId]);
}
