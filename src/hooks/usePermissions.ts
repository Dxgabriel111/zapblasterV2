import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

export type AppRole = "admin" | "operator" | "viewer";

export interface Permissions {
  role: AppRole | null;
  loading: boolean;
  isAdmin: boolean;
  isOperator: boolean;
  isViewer: boolean;
  canCreateCampaigns: boolean;
  canExecuteCampaigns: boolean;
  canManageTeam: boolean;
  canConfigureApi: boolean;
  canViewReports: boolean;
  canManageContacts: boolean;
  canManageBlacklist: boolean;
  canManageTemplates: boolean;
  canManageSchedules: boolean;
}

export function usePermissions(): Permissions {
  const [role, setRole] = useState<AppRole | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    async function fetchRole() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        // No user logged in — grant full access (no auth system yet)
        if (mounted) { setRole("admin"); setLoading(false); }
        return;
      }

      const { data } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .limit(1)
        .maybeSingle();

      if (mounted) {
        // Default to admin if no role found (e.g. first user)
        setRole((data?.role as AppRole) || "admin");
        setLoading(false);
      }
    }

    fetchRole();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => {
      fetchRole();
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const isAdmin = role === "admin";
  const isOperator = role === "operator";
  const isViewer = role === "viewer";

  return {
    role,
    loading,
    isAdmin,
    isOperator,
    isViewer,
    canCreateCampaigns: isAdmin || isOperator,
    canExecuteCampaigns: isAdmin || isOperator,
    canManageTeam: isAdmin,
    canConfigureApi: isAdmin,
    canViewReports: true, // all roles
    canManageContacts: isAdmin || isOperator,
    canManageBlacklist: isAdmin || isOperator,
    canManageTemplates: isAdmin || isOperator,
    canManageSchedules: isAdmin || isOperator,
  };
}
