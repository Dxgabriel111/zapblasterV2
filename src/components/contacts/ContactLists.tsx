import { useState, useEffect, useCallback } from "react";
import { Trash2, Loader2, ChevronDown, ChevronUp, ListChecks, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import ContactListDetail from "./ContactListDetail";

interface ContactList {
  id: string;
  name: string;
  created_at: string;
  member_count: number;
}

interface ContactListsProps {
  workspaceId: string | null;
  refreshKey?: number;
}

export default function ContactLists({ workspaceId, refreshKey }: ContactListsProps) {
  const { toast } = useToast();
  const [lists, setLists] = useState<ContactList[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);
  const [viewingList, setViewingList] = useState<{ id: string; name: string } | null>(null);

  const fetchLists = useCallback(async () => {
    if (!workspaceId) { setLoading(false); return; }
    const { data } = await supabase
      .from("contact_lists")
      .select("id, name, created_at, contact_list_members(count)")
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false });

    const parsed: ContactList[] = (data || []).map((l: Record<string, unknown>) => ({
      id: String(l.id),
      name: String(l.name),
      created_at: String(l.created_at),
      member_count: (l.contact_list_members as { count: number }[])?.[0]?.count ?? 0,
    }));
    setLists(parsed);
    setLoading(false);
  }, [workspaceId]);

  useEffect(() => { fetchLists(); }, [fetchLists, refreshKey]);

  const handleDelete = useCallback(async (id: string, name: string) => {
    setDeleting(id);
    const { error } = await supabase.from("contact_lists").delete().eq("id", id);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Lista removida", description: `"${name}" foi excluída.` });
      fetchLists();
    }
    setDeleting(null);
  }, [toast, fetchLists]);

  if (loading) return null;
  if (lists.length === 0) return null;

  return (
    <>
      <div className="bg-card rounded-xl border overflow-hidden">
        <button
          type="button"
          className="w-full flex items-center justify-between px-5 py-4 hover:bg-muted/30 transition-colors"
          onClick={() => setExpanded((v) => !v)}
        >
          <div className="flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-primary" />
            <span className="font-semibold text-sm">Listas de Contatos</span>
            <Badge variant="secondary" className="text-xs">{lists.length}</Badge>
          </div>
          {expanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
        </button>

        {expanded && (
          <div className="divide-y border-t">
            {lists.map((l) => (
              <div key={l.id} className="flex items-center justify-between px-5 py-3">
                <div
                  className="flex-1 cursor-pointer"
                  onClick={() => setViewingList({ id: l.id, name: l.name })}
                >
                  <p className="text-sm font-medium hover:text-primary transition-colors">{l.name}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {l.member_count} contato{l.member_count !== 1 ? "s" : ""} · criada em{" "}
                    {new Date(l.created_at).toLocaleDateString("pt-BR")}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-foreground"
                    title="Ver contatos"
                    onClick={() => setViewingList({ id: l.id, name: l.name })}
                  >
                    <Eye className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive hover:text-destructive"
                    disabled={deleting === l.id}
                    onClick={() => handleDelete(l.id, l.name)}
                  >
                    {deleting === l.id
                      ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : <Trash2 className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ContactListDetail
        list={viewingList}
        workspaceId={workspaceId}
        onClose={() => setViewingList(null)}
        onUpdate={fetchLists}
      />
    </>
  );
}
