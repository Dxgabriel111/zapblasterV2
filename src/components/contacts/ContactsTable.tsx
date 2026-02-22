import { useState, useCallback, useEffect } from "react";
import {
  Search, Filter, Trash2, Download, Pencil, Loader2,
  CheckCircle2, XCircle, HelpCircle, ChevronLeft, ChevronRight, ListPlus, FolderPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableHeader, TableBody, TableHead, TableRow, TableCell,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

interface Contact {
  id: string;
  phone: string;
  name: string | null;
  has_whatsapp: boolean | null;
  is_blacklisted: boolean;
  source: string | null;
  custom_fields: Record<string, unknown> | null;
  created_at: string;
  deleted_at: string | null;
}

interface ContactsTableProps {
  workspaceId: string | null;
  refreshKey: number;
  onListCreated?: () => void;
}

const PAGE_SIZE_OPTIONS = [50, 100, 150, 200];

export default function ContactsTable({ workspaceId, refreshKey, onListCreated }: ContactsTableProps) {
  const { toast } = useToast();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);

  // Edit modal
  const [editContact, setEditContact] = useState<Contact | null>(null);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [saving, setSaving] = useState(false);

  // Create list modal
  const [createListModal, setCreateListModal] = useState(false);
  const [listName, setListName] = useState("");
  const [creatingList, setCreatingList] = useState(false);

  // Add to existing list modal
  const [addToListModal, setAddToListModal] = useState(false);
  const [existingLists, setExistingLists] = useState<{ id: string; name: string }[]>([]);
  const [selectedListId, setSelectedListId] = useState("");
  const [addingToList, setAddingToList] = useState(false);

  const fetchContacts = useCallback(async () => {
    if (!workspaceId) { setLoading(false); return; }
    setLoading(true);

    let query = supabase
      .from("contacts")
      .select("*", { count: "exact" })
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .range(page * pageSize, (page + 1) * pageSize - 1);

    if (search) {
      query = query.or(`phone.ilike.%${search}%,name.ilike.%${search}%`);
    }

    if (statusFilter === "has_whatsapp") query = query.eq("has_whatsapp", true);
    else if (statusFilter === "no_whatsapp") query = query.eq("has_whatsapp", false);
    else if (statusFilter === "unchecked") query = query.is("has_whatsapp", null);
    else if (statusFilter === "blacklisted") query = query.eq("is_blacklisted", true);

    const { data, count, error } = await query;
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      setContacts((data as Contact[]) || []);
      setTotal(count || 0);
    }
    setLoading(false);
  }, [workspaceId, page, pageSize, search, statusFilter, toast]);

  useEffect(() => { fetchContacts(); }, [fetchContacts, refreshKey]);

  // Reset page when filters or page size change
  useEffect(() => { setPage(0); }, [search, statusFilter, pageSize]);

  const toggleSelectAll = () => {
    if (selected.size === contacts.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(contacts.map((c) => c.id)));
    }
  };

  const toggleSelect = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
  };

  const handleDeleteSelected = useCallback(async () => {
    if (selected.size === 0) return;
    setDeleting(true);
    const { error } = await supabase
      .from("contacts")
      .update({ deleted_at: new Date().toISOString() })
      .in("id", Array.from(selected));
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Excluídos", description: `${selected.size} contatos removidos.` });
      setSelected(new Set());
      fetchContacts();
    }
    setDeleting(false);
  }, [selected, toast, fetchContacts]);

  const handleExport = useCallback(() => {
    const csvRows = [["Telefone", "Nome", "WhatsApp", "Blacklist", "Fonte"].join(",")];
    contacts.forEach((c) => {
      csvRows.push(
        [c.phone, c.name || "", c.has_whatsapp === null ? "" : String(c.has_whatsapp), String(c.is_blacklisted), c.source || ""].join(",")
      );
    });
    const blob = new Blob([csvRows.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "contatos.csv";
    a.click();
    URL.revokeObjectURL(url);
  }, [contacts]);

  const handleDeleteSingle = useCallback(async (id: string) => {
    const { error } = await supabase
      .from("contacts")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      fetchContacts();
    }
  }, [toast, fetchContacts]);

  const handleEditSave = useCallback(async () => {
    if (!editContact) return;
    setSaving(true);
    const { error } = await supabase.from("contacts").update({ name: editName, phone: editPhone }).eq("id", editContact.id);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Salvo" });
      setEditContact(null);
      fetchContacts();
    }
    setSaving(false);
  }, [editContact, editName, editPhone, toast, fetchContacts]);

  const handleCreateList = useCallback(async () => {
    if (!workspaceId || !listName.trim()) return;
    setCreatingList(true);
    const { data: list, error } = await supabase
      .from("contact_lists")
      .insert({ workspace_id: workspaceId, name: listName.trim() })
      .select("id")
      .single();
    if (error || !list) {
      toast({ title: "Erro", description: error?.message || "Falha ao criar lista.", variant: "destructive" });
      setCreatingList(false);
      return;
    }
    const members = Array.from(selected).map((contact_id) => ({ list_id: list.id, contact_id }));
    const { error: membersError } = await supabase.from("contact_list_members").insert(members);
    if (membersError) {
      toast({ title: "Erro", description: membersError.message, variant: "destructive" });
    } else {
      toast({ title: "Lista criada", description: `"${listName.trim()}" criada com ${selected.size} contatos.` });
      setCreateListModal(false);
      setListName("");
      setSelected(new Set());
      onListCreated?.();
    }
    setCreatingList(false);
  }, [workspaceId, listName, selected, toast, onListCreated]);

  const loadExistingLists = useCallback(async () => {
    if (!workspaceId) return;
    const { data } = await supabase
      .from("contact_lists")
      .select("id, name")
      .eq("workspace_id", workspaceId)
      .order("name");
    setExistingLists(data || []);
  }, [workspaceId]);

  const handleAddToList = useCallback(async () => {
    if (!selectedListId || selected.size === 0) return;
    setAddingToList(true);
    const members = Array.from(selected).map((contact_id) => ({ list_id: selectedListId, contact_id }));
    const { error } = await supabase
      .from("contact_list_members")
      .upsert(members, { onConflict: "list_id,contact_id", ignoreDuplicates: true });
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      const name = existingLists.find((l) => l.id === selectedListId)?.name || "";
      toast({ title: "Contatos adicionados", description: `${selected.size} contato${selected.size !== 1 ? "s" : ""} adicionado${selected.size !== 1 ? "s" : ""} à lista "${name}".` });
      setAddToListModal(false);
      setSelectedListId("");
      setSelected(new Set());
    }
    setAddingToList(false);
  }, [selectedListId, selected, existingLists, toast]);

  const totalPages = Math.ceil(total / pageSize);

  const formatPhone = (phone: string) => {
    if (phone.length === 13) {
      return `+${phone.slice(0, 2)} (${phone.slice(2, 4)}) ${phone.slice(4, 9)}-${phone.slice(9)}`;
    }
    if (phone.length === 12) {
      return `+${phone.slice(0, 2)} (${phone.slice(2, 4)}) ${phone.slice(4, 8)}-${phone.slice(8)}`;
    }
    return phone;
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por nome ou número..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>

        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[160px]">
            <Filter className="h-4 w-4 mr-2" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos</SelectItem>
            <SelectItem value="has_whatsapp">Com WhatsApp</SelectItem>
            <SelectItem value="no_whatsapp">Sem WhatsApp</SelectItem>
            <SelectItem value="unchecked">Não verificado</SelectItem>
            <SelectItem value="blacklisted">Blacklist</SelectItem>
          </SelectContent>
        </Select>

        <Button
          variant="outline"
          size="sm"
          className="border-primary/50 text-primary hover:bg-primary/10"
          onClick={() => { setListName(""); setCreateListModal(true); }}
          disabled={selected.size === 0}
        >
          <ListPlus className="h-4 w-4 mr-1" />
          Criar Lista ({selected.size})
        </Button>

        <Button
          variant="outline"
          size="sm"
          className="border-success/50 text-success hover:bg-success/10"
          onClick={async () => { await loadExistingLists(); setSelectedListId(""); setAddToListModal(true); }}
          disabled={selected.size === 0}
        >
          <FolderPlus className="h-4 w-4 mr-1" />
          Adicionar à Lista ({selected.size})
        </Button>

        <Button variant="destructive" size="sm" onClick={handleDeleteSelected} disabled={selected.size === 0 || deleting}>
          {deleting ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Trash2 className="h-4 w-4 mr-1" />}
          Excluir Selecionados
        </Button>

        <Button variant="outline" size="sm" onClick={handleExport}>
          <Download className="h-4 w-4 mr-1" />
          Exportar
        </Button>
      </div>

      {/* Selection counter */}
      <p className="text-sm text-muted-foreground">
        {selected.size > 0 ? `${selected.size} selecionados de ` : ""}{total} contato{total !== 1 ? "s" : ""}
      </p>

      {/* Table */}
      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : contacts.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          Nenhum contato encontrado.
        </div>
      ) : (
        <div className="bg-card rounded-xl border overflow-hidden">
          {/* Scrollable table body — fixed height, header sticky */}
          <div className="h-[350px] overflow-y-auto">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      checked={contacts.length > 0 && selected.size === contacts.length}
                      onCheckedChange={toggleSelectAll}
                    />
                  </TableHead>
                  <TableHead>Número</TableHead>
                  <TableHead>Nome</TableHead>
                  <TableHead className="text-center">WhatsApp</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {contacts.map((c) => (
                  <TableRow key={c.id} data-state={selected.has(c.id) ? "selected" : undefined}>
                    <TableCell>
                      <Checkbox
                        checked={selected.has(c.id)}
                        onCheckedChange={() => toggleSelect(c.id)}
                      />
                    </TableCell>
                    <TableCell className="font-mono text-sm">{formatPhone(c.phone)}</TableCell>
                    <TableCell>{c.name || "—"}</TableCell>
                    <TableCell className="text-center">
                      {c.has_whatsapp === true && <CheckCircle2 className="h-4 w-4 text-success mx-auto" />}
                      {c.has_whatsapp === false && <XCircle className="h-4 w-4 text-destructive mx-auto" />}
                      {c.has_whatsapp === null && <HelpCircle className="h-4 w-4 text-muted-foreground mx-auto" />}
                    </TableCell>
                    <TableCell className="text-center">
                      {c.is_blacklisted ? (
                        <Badge variant="outline" className="border-destructive/50 text-destructive text-xs">Blacklist</Badge>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground text-xs">Ativo</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => {
                            setEditContact(c);
                            setEditName(c.name || "");
                            setEditPhone(c.phone);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:text-destructive"
                          onClick={() => handleDeleteSingle(c.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Footer: page size + pagination */}
          <div className="flex items-center justify-between px-4 py-3 border-t gap-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span className="hidden sm:inline">Exibir por página</span>
              <Select
                value={String(pageSize)}
                onValueChange={(v) => setPageSize(Number(v))}
              >
                <SelectTrigger className="h-8 w-[70px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZE_OPTIONS.map((n) => (
                    <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <p className="text-sm text-muted-foreground whitespace-nowrap">
                Página {page + 1} de {Math.max(1, totalPages)}
              </p>
              <div className="flex gap-1">
                <Button variant="outline" size="icon" className="h-8 w-8" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" className="h-8 w-8" disabled={page >= totalPages - 1} onClick={() => setPage(page + 1)}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create List Modal */}
      <Dialog open={createListModal} onOpenChange={setCreateListModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Criar Lista de Contatos</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              {selected.size} contato{selected.size !== 1 ? "s" : ""} selecionado{selected.size !== 1 ? "s" : ""} serão adicionados a esta lista.
            </p>
            <div className="space-y-2">
              <Label>Nome da lista</Label>
              <Input
                value={listName}
                onChange={(e) => setListName(e.target.value)}
                placeholder="Ex: Clientes VIP, Leads Frios..."
                onKeyDown={(e) => { if (e.key === "Enter") handleCreateList(); }}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateListModal(false)}>Cancelar</Button>
            <Button onClick={handleCreateList} disabled={!listName.trim() || creatingList}>
              {creatingList ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <ListPlus className="h-4 w-4 mr-2" />}
              Criar Lista
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add to Existing List Modal */}
      <Dialog open={addToListModal} onOpenChange={(open) => { if (!open) setAddToListModal(false); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adicionar à Lista Existente</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              {selected.size} contato{selected.size !== 1 ? "s" : ""} selecionado{selected.size !== 1 ? "s" : ""} serão adicionados à lista escolhida. Contatos já presentes serão ignorados.
            </p>
            {existingLists.length === 0 ? (
              <p className="text-sm text-center text-muted-foreground py-4">
                Nenhuma lista criada ainda. Crie uma lista primeiro usando "Criar Lista".
              </p>
            ) : (
              <div className="space-y-2">
                <Label>Lista de destino</Label>
                <Select value={selectedListId} onValueChange={setSelectedListId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecionar lista..." />
                  </SelectTrigger>
                  <SelectContent>
                    {existingLists.map((l) => (
                      <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddToListModal(false)}>Cancelar</Button>
            <Button onClick={handleAddToList} disabled={!selectedListId || addingToList || existingLists.length === 0}>
              {addingToList ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <FolderPlus className="h-4 w-4 mr-2" />}
              Adicionar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Modal */}
      <Dialog open={!!editContact} onOpenChange={(open) => { if (!open) setEditContact(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar Contato</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Telefone</Label>
              <Input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Nome</Label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditContact(null)}>Cancelar</Button>
            <Button onClick={handleEditSave} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
