import { useState, useEffect, useCallback } from "react";
import { Search, Loader2, List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Table, TableHeader, TableBody, TableHead, TableRow, TableCell,
} from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";

interface SimpleContact {
  id: string;
  phone: string;
  name: string | null;
}

interface ContactList {
  id: string;
  name: string;
  member_count: number;
}

interface ContactSelectorProps {
  workspaceId: string | null;
  selected: SimpleContact[];
  onChange: (contacts: SimpleContact[]) => void;
}

export default function ContactSelector({ workspaceId, selected, onChange }: ContactSelectorProps) {
  const [mode, setMode] = useState<"all" | "manual" | "list">("all");
  const [allContacts, setAllContacts] = useState<SimpleContact[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [modalSelected, setModalSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);

  // Lists
  const [lists, setLists] = useState<ContactList[]>([]);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [listsLoading, setListsLoading] = useState(false);

  // Fetch all contacts count (excluding soft-deleted)
  useEffect(() => {
    if (!workspaceId) return;
    supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .then(({ count }) => setTotalCount(count || 0));
  }, [workspaceId]);

  // When mode is "all", load all active contacts for dispatches
  useEffect(() => {
    if (mode !== "all" || !workspaceId) return;
    supabase
      .from("contacts")
      .select("id, phone, name")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("name")
      .then(({ data }) => {
        onChange((data || []) as SimpleContact[]);
      });
  }, [mode, workspaceId, onChange]);

  // When mode is "list", load available lists
  useEffect(() => {
    if (mode !== "list" || !workspaceId) return;
    setListsLoading(true);
    supabase
      .from("contact_lists")
      .select("id, name, contact_list_members(count)")
      .eq("workspace_id", workspaceId)
      .order("name")
      .then(({ data }) => {
        const parsed: ContactList[] = (data || []).map((l: Record<string, unknown>) => ({
          id: String(l.id),
          name: String(l.name),
          member_count: (l.contact_list_members as { count: number }[])?.[0]?.count ?? 0,
        }));
        setLists(parsed);
        setListsLoading(false);
        // If there was a previously selected list, keep it; otherwise clear contacts
        if (!selectedListId) onChange([]);
      });
  }, [mode, workspaceId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load contacts when a list is picked
  const handleSelectList = useCallback(async (listId: string) => {
    setSelectedListId(listId);
    setLoading(true);
    const { data } = await supabase
      .from("contact_list_members")
      .select("contacts(id, phone, name)")
      .eq("list_id", listId);
    const contacts: SimpleContact[] = (data || [])
      .map((row: Record<string, unknown>) => row.contacts as SimpleContact)
      .filter(Boolean);
    onChange(contacts);
    setLoading(false);
  }, [onChange]);

  const openModal = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    const { data } = await supabase
      .from("contacts")
      .select("id, phone, name")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("name")
      .limit(500);
    setAllContacts((data || []) as SimpleContact[]);
    setModalSelected(new Set(selected.map((c) => c.id)));
    setLoading(false);
    setModalOpen(true);
  }, [workspaceId, selected]);

  const toggleAll = () => {
    const filtered = allContacts.filter((c) =>
      !search || (c.name || "").toLowerCase().includes(search.toLowerCase()) || c.phone.includes(search)
    );
    if (modalSelected.size === filtered.length) {
      setModalSelected(new Set());
    } else {
      setModalSelected(new Set(filtered.map((c) => c.id)));
    }
  };

  const toggle = (id: string) => {
    const next = new Set(modalSelected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setModalSelected(next);
  };

  const confirmSelection = () => {
    const sel = allContacts.filter((c) => modalSelected.has(c.id));
    onChange(sel);
    setModalOpen(false);
  };

  const filtered = allContacts.filter((c) =>
    !search || (c.name || "").toLowerCase().includes(search.toLowerCase()) || c.phone.includes(search)
  );

  const formatPhone = (p: string) => {
    if (p.length === 13) return `+${p.slice(0,2)} (${p.slice(2,4)}) ${p.slice(4,9)}-${p.slice(9)}`;
    return p;
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant={mode === "all" ? "default" : "outline"}
          size="sm"
          onClick={() => setMode("all")}
        >
          Todos os contatos ({totalCount})
        </Button>
        <Button
          type="button"
          variant={mode === "manual" ? "default" : "outline"}
          size="sm"
          onClick={() => { setMode("manual"); openModal(); }}
        >
          Selecionar manualmente
        </Button>
        <Button
          type="button"
          variant={mode === "list" ? "default" : "outline"}
          size="sm"
          onClick={() => { setSelectedListId(null); setMode("list"); }}
        >
          <List className="h-3.5 w-3.5 mr-1" />
          Usar Lista
        </Button>
      </div>

      {/* List picker */}
      {mode === "list" && (
        <div className="space-y-2">
          {listsLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando listas...
            </div>
          ) : lists.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma lista criada ainda. Vá em Contatos, selecione contatos e clique em "Criar Lista".
            </p>
          ) : (
            <div className="border rounded-lg divide-y overflow-hidden">
              {lists.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className={`w-full flex items-center justify-between px-4 py-2.5 text-sm text-left transition-colors ${
                    selectedListId === l.id
                      ? "bg-primary/10 text-primary font-medium"
                      : "hover:bg-muted/50"
                  }`}
                  onClick={() => handleSelectList(l.id)}
                >
                  <span>{l.name}</span>
                  <span className="text-xs text-muted-foreground">{l.member_count} contatos</span>
                </button>
              ))}
            </div>
          )}
          {loading && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando contatos da lista...
            </div>
          )}
        </div>
      )}

      <p className="text-sm text-muted-foreground">
        {selected.length} contato{selected.length !== 1 ? "s" : ""} selecionado{selected.length !== 1 ? "s" : ""} para esta campanha
      </p>

      {mode === "manual" && (
        <Button type="button" variant="outline" size="sm" onClick={openModal}>
          Alterar seleção
        </Button>
      )}

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-xl max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Selecionar Contatos</DialogTitle>
          </DialogHeader>

          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Buscar..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>

          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <div className="flex-1 overflow-auto border rounded-lg">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox
                        checked={filtered.length > 0 && modalSelected.size === filtered.length}
                        onCheckedChange={toggleAll}
                      />
                    </TableHead>
                    <TableHead>Nome</TableHead>
                    <TableHead>Telefone</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.slice(0, 200).map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>
                        <Checkbox checked={modalSelected.has(c.id)} onCheckedChange={() => toggle(c.id)} />
                      </TableCell>
                      <TableCell>{c.name || "—"}</TableCell>
                      <TableCell className="font-mono text-sm">{formatPhone(c.phone)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          <DialogFooter>
            <p className="text-sm text-muted-foreground mr-auto">{modalSelected.size} selecionados</p>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancelar</Button>
            <Button onClick={confirmSelection}>Confirmar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
