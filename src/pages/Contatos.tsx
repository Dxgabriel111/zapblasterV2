import { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import ContactImport from "@/components/contacts/ContactImport";
import ContactsTable from "@/components/contacts/ContactsTable";
import ContactLists from "@/components/contacts/ContactLists";

export default function Contatos() {
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [listsRefreshKey, setListsRefreshKey] = useState(0);

  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setLoading(false); return; }

      const { data: profile } = await supabase
        .from("profiles")
        .select("workspace_id")
        .eq("id", user.id)
        .maybeSingle();

      setWorkspaceId(profile?.workspace_id || null);
      setLoading(false);
    }
    load();
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Contatos</h1>

      <ContactImport
        workspaceId={workspaceId}
        onImported={() => setRefreshKey((k) => k + 1)}
      />

      <ContactLists workspaceId={workspaceId} refreshKey={listsRefreshKey} />

      <ContactsTable
        workspaceId={workspaceId}
        refreshKey={refreshKey}
        onListCreated={() => setListsRefreshKey((k) => k + 1)}
      />
    </div>
  );
}
