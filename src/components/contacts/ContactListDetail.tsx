import { useState, useEffect, useCallback, useRef } from "react";
import * as XLSX from "xlsx";
import {
  Trash2, Pencil, Loader2, Search, Download, Plus, Upload,
  CheckCircle2, XCircle, HelpCircle, ArrowLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Table, TableHeader, TableBody, TableHead, TableRow, TableCell,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

interface ListMember {
  member_id: string;
  contact_id: string;
  phone: string;
  name: string | null;
  has_whatsapp: boolean | null;
  is_blacklisted: boolean | null;
}

interface ContactListDetailProps {
  list: { id: string; name: string } | null;
  workspaceId: string | null;
  onClose: () => void;
  onUpdate: () => void;
}

function normalizePhone(raw: string): string {
  let cleaned = raw.replace(/[\s\-().+]/g, "");
  if (cleaned.length >= 10 && cleaned.length <= 11 && !cleaned.startsWith("55")) {
    cleaned = "55" + cleaned;
  }
  return cleaned;
}

export default function ContactListDetail({
  list, workspaceId, onClose, onUpdate,
}: ContactListDetailProps) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [members, setMembers] = useState<ListMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Remove
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removingSelected, setRemovingSelected] = useState(false);

  // Edit
  const [editMember, setEditMember] = useState<ListMember | null>(null);
  const [editPhone, setEditPhone] = useState("");
  const [editName, setEditName] = useState("");
  const [saving, setSaving] = useState(false);

  // Add contacts
  const [addOpen, setAddOpen] = useState(false);
  const [addPhone, setAddPhone] = useState("");
  const [addName, setAddName] = useState("");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);

  const fetchMembers = useCallback(async () => {
    if (!list) return;
    setLoading(true);
    const { data, error } = await supabase
      .from("contact_list_members")
      .select("id, contact_id, contacts(phone, name, has_whatsapp, is_blacklisted)")
      .eq("list_id", list.id);

    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      const parsed: ListMember[] = (data || []).map((row) => {
        const c = row.contacts as { phone: string; name: string | null; has_whatsapp: boolean | null; is_blacklisted: boolean | null } | null;
        return {
          member_id: row.id,
          contact_id: row.contact_id,
          phone: c?.phone || "",
          name: c?.name || null,
          has_whatsapp: c?.has_whatsapp ?? null,
          is_blacklisted: c?.is_blacklisted ?? null,
        };
      });
      setMembers(parsed);
    }
    setLoading(false);
  }, [list, toast]);

  useEffect(() => {
    if (list) {
      fetchMembers();
      setSearch("");
      setSelected(new Set());
    }
  }, [list, fetchMembers]);

  const filtered = members.filter((m) => {
    if (!search) return true;
    return (
      m.phone.includes(search) ||
      (m.name || "").toLowerCase().includes(search.toLowerCase())
    );
  });

  const toggleSelectAll = () => {
    if (selected.size === filtered.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(filtered.map((m) => m.member_id)));
    }
  };

  const toggleSelect = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
  };

  const handleRemoveSingle = useCallback(async () => {
    if (!confirmRemoveId) return;
    setRemoving(true);
    const { error } = await supabase
      .from("contact_list_members")
      .delete()
      .eq("id", confirmRemoveId);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Removido", description: "Contato removido da lista." });
      setConfirmRemoveId(null);
      fetchMembers();
      onUpdate();
    }
    setRemoving(false);
  }, [confirmRemoveId, toast, fetchMembers, onUpdate]);

  const handleRemoveSelected = useCallback(async () => {
    if (selected.size === 0) return;
    setRemovingSelected(true);
    const { error } = await supabase
      .from("contact_list_members")
      .delete()
      .in("id", Array.from(selected));
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Removidos", description: `${selected.size} contatos removidos da lista.` });
      setSelected(new Set());
      fetchMembers();
      onUpdate();
    }
    setRemovingSelected(false);
  }, [selected, toast, fetchMembers, onUpdate]);

  const handleEditSave = useCallback(async () => {
    if (!editMember) return;
    setSaving(true);
    const phone = normalizePhone(editPhone);
    const { error } = await supabase
      .from("contacts")
      .update({ phone, name: editName.trim() || null })
      .eq("id", editMember.contact_id);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Salvo" });
      setEditMember(null);
      fetchMembers();
    }
    setSaving(false);
  }, [editMember, editPhone, editName, toast, fetchMembers]);

  const handleAddManual = useCallback(async () => {
    if (!workspaceId || !list || !addPhone.trim()) return;
    setAdding(true);
    const phone = normalizePhone(addPhone.trim());

    const { data: existing } = await supabase
      .from("contacts")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("phone", phone)
      .maybeSingle();

    let contactId = existing?.id;

    if (!contactId) {
      const { data: newContact, error } = await supabase
        .from("contacts")
        .insert({ workspace_id: workspaceId, phone, name: addName.trim() || null })
        .select("id")
        .single();
      if (error || !newContact) {
        toast({ title: "Erro", description: error?.message || "Falha ao criar contato.", variant: "destructive" });
        setAdding(false);
        return;
      }
      contactId = newContact.id;
    }

    const { data: alreadyIn } = await supabase
      .from("contact_list_members")
      .select("id")
      .eq("list_id", list.id)
      .eq("contact_id", contactId)
      .maybeSingle();

    if (alreadyIn) {
      toast({ title: "Já na lista", description: "Este contato já está nesta lista." });
      setAdding(false);
      return;
    }

    const { error: memberError } = await supabase
      .from("contact_list_members")
      .insert({ list_id: list.id, contact_id: contactId });

    if (memberError) {
      toast({ title: "Erro", description: memberError.message, variant: "destructive" });
    } else {
      toast({ title: "Adicionado", description: `${phone} adicionado à lista.` });
      setAddPhone("");
      setAddName("");
      fetchMembers();
      onUpdate();
    }
    setAdding(false);
  }, [workspaceId, list, addPhone, addName, toast, fetchMembers, onUpdate]);

  const handleFileImport = useCallback(async (file: File) => {
    if (!workspaceId || !list) return;
    setImporting(true);
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: "array" });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<Record<string, string>>(sheet, { defval: "" });

        if (!rows.length) {
          toast({ title: "Arquivo vazio", variant: "destructive" });
          setImporting(false);
          return;
        }

        const cols = Object.keys(rows[0]);
        const phoneCol = cols.find((c) =>
          ["telefone", "phone", "numero", "número", "whatsapp", "celular", "fone", "tel"].includes(c.toLowerCase().trim())
        ) || cols[0];
        const nameCol = cols.find((c) =>
          ["nome", "name", "contato", "contact"].includes(c.toLowerCase().trim())
        );

        let added = 0;
        let skipped = 0;

        for (const row of rows) {
          const phone = normalizePhone(String(row[phoneCol] || ""));
          if (phone.length < 12) { skipped++; continue; }
          const name = nameCol ? String(row[nameCol] || "").trim() || null : null;

          const { data: existing } = await supabase
            .from("contacts")
            .select("id")
            .eq("workspace_id", workspaceId)
            .eq("phone", phone)
            .maybeSingle();

          let contactId = existing?.id;
          if (!contactId) {
            const { data: newC } = await supabase
              .from("contacts")
              .insert({ workspace_id: workspaceId, phone, name })
              .select("id")
              .single();
            contactId = newC?.id;
          }

          if (!contactId) { skipped++; continue; }

          const { error } = await supabase
            .from("contact_list_members")
            .insert({ list_id: list.id, contact_id: contactId });

          if (!error) added++; else skipped++;
        }

        toast({
          title: "Importação concluída",
          description: `${added} adicionados${skipped > 0 ? `, ${skipped} ignorados` : ""}.`,
        });
        fetchMembers();
        onUpdate();
      } catch {
        toast({ title: "Erro ao ler arquivo", variant: "destructive" });
      }
      setImporting(false);
    };
    reader.readAsArrayBuffer(file);
  }, [workspaceId, list, toast, fetchMembers, onUpdate]);

  const handleExport = useCallback(() => {
    if (!list) return;
    const rows = [["Telefone", "Nome", "WhatsApp", "Blacklist"].join(",")];
    members.forEach((m) => {
      rows.push([
        m.phone,
        `"${(m.name || "").replace(/"/g, '""')}"`,
        m.has_whatsapp === null ? "" : String(m.has_whatsapp),
        String(m.is_blacklisted || false),
      ].join(","));
    });
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${list.name}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [list, members]);

  const formatPhone = (p: string) => {
    if (p.length === 13) return `+${p.slice(0, 2)} (${p.slice(2, 4)}) ${p.slice(4, 9)}-${p.slice(9)}`;
    if (p.length === 12) return `+${p.slice(0, 2)} (${p.slice(2, 4)}) ${p.slice(4, 8)}-${p.slice(8)}`;
    return p;
  };

  return (
    <>
      {/* Main detail dialog */}
      <Dialog open={!!list} onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col gap-0 p-0 overflow-hidden">

          {/* Header */}
          <div className="flex items-center justify-between pl-6 pr-14 py-4 border-b shrink-0">
            <div className="flex items-center gap-3">
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose}>
                <ArrowLeft className="h-4 w-4" />
              </Button>
              <div>
                <h2 className="font-semibold text-base leading-tight">{list?.name}</h2>
                <p className="text-xs text-muted-foreground">
                  {members.length} contato{members.length !== 1 ? "s" : ""}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setAddOpen(true)}>
                <Plus className="h-4 w-4 mr-1" />
                Adicionar Contatos
              </Button>
              <Button variant="outline" size="sm" onClick={handleExport} disabled={members.length === 0}>
                <Download className="h-4 w-4 mr-1" />
                Exportar
              </Button>
            </div>
          </div>

          {/* Toolbar */}
          <div className="flex items-center gap-3 px-6 py-3 border-b shrink-0">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar por número ou nome..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-9"
              />
            </div>
            <p className="text-sm text-muted-foreground whitespace-nowrap">
              {selected.size > 0 ? `${selected.size} selecionados de ` : ""}
              {filtered.length} contato{filtered.length !== 1 ? "s" : ""}
            </p>
            {selected.size > 0 && (
              <Button
                variant="destructive"
                size="sm"
                onClick={handleRemoveSelected}
                disabled={removingSelected}
              >
                {removingSelected
                  ? <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                  : <Trash2 className="h-4 w-4 mr-1" />}
                Remover Selecionados
              </Button>
            )}
          </div>

          {/* Table */}
          <div className="flex-1 overflow-auto px-6 py-3">
            {loading ? (
              <div className="flex justify-center py-16">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : filtered.length === 0 ? (
              <div className="text-center py-16 text-sm text-muted-foreground">
                {members.length === 0
                  ? "Nenhum contato nesta lista."
                  : "Nenhum resultado para a busca."}
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox
                        checked={filtered.length > 0 && selected.size === filtered.length}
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
                  {filtered.map((m) => (
                    <TableRow key={m.member_id} data-state={selected.has(m.member_id) ? "selected" : undefined}>
                      <TableCell>
                        <Checkbox
                          checked={selected.has(m.member_id)}
                          onCheckedChange={() => toggleSelect(m.member_id)}
                        />
                      </TableCell>
                      <TableCell className="font-mono text-sm">{formatPhone(m.phone)}</TableCell>
                      <TableCell>{m.name || "—"}</TableCell>
                      <TableCell className="text-center">
                        {m.has_whatsapp === true && <CheckCircle2 className="h-4 w-4 text-success mx-auto" />}
                        {m.has_whatsapp === false && <XCircle className="h-4 w-4 text-destructive mx-auto" />}
                        {m.has_whatsapp === null && <HelpCircle className="h-4 w-4 text-muted-foreground mx-auto" />}
                      </TableCell>
                      <TableCell className="text-center">
                        {m.is_blacklisted ? (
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
                              setEditMember(m);
                              setEditPhone(m.phone);
                              setEditName(m.name || "");
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            onClick={() => setConfirmRemoveId(m.member_id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit contact dialog */}
      <Dialog open={!!editMember} onOpenChange={(open) => { if (!open) setEditMember(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Editar Contato</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Telefone</Label>
              <Input
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="5511999999999"
              />
            </div>
            <div className="space-y-2">
              <Label>Nome</Label>
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="Opcional"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditMember(null)}>Cancelar</Button>
            <Button onClick={handleEditSave} disabled={saving || !editPhone.trim()}>
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm remove dialog */}
      <Dialog open={!!confirmRemoveId} onOpenChange={(open) => { if (!open) setConfirmRemoveId(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Remover da lista?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground py-2">
            Tem certeza que deseja remover este contato da lista? Ele não será excluído dos seus contatos gerais.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmRemoveId(null)}>Cancelar</Button>
            <Button variant="destructive" onClick={handleRemoveSingle} disabled={removing}>
              {removing && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Remover
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add contacts dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Adicionar Contatos</DialogTitle>
          </DialogHeader>
          <div className="space-y-5 py-1">

            {/* Manual */}
            <div className="space-y-3">
              <p className="text-sm font-medium">Adicionar manualmente</p>
              <div className="space-y-2">
                <Label>Telefone *</Label>
                <Input
                  value={addPhone}
                  onChange={(e) => setAddPhone(e.target.value)}
                  placeholder="Ex: 5511999999999"
                  onKeyDown={(e) => { if (e.key === "Enter") handleAddManual(); }}
                />
              </div>
              <div className="space-y-2">
                <Label>Nome (opcional)</Label>
                <Input
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  placeholder="Nome do contato"
                />
              </div>
              <Button
                className="w-full"
                onClick={handleAddManual}
                disabled={!addPhone.trim() || adding}
              >
                {adding
                  ? <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  : <Plus className="h-4 w-4 mr-2" />}
                Adicionar
              </Button>
            </div>

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-background px-2 text-muted-foreground">ou</span>
              </div>
            </div>

            {/* File import */}
            <div className="space-y-3">
              <p className="text-sm font-medium">Importar arquivo</p>
              <p className="text-xs text-muted-foreground">
                Formatos aceitos: .xlsx, .xls, .csv — Coluna de telefone + coluna de nome (opcional)
              </p>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileImport(file);
                  e.target.value = "";
                }}
              />
              <Button
                variant="outline"
                className="w-full"
                onClick={() => fileRef.current?.click()}
                disabled={importing}
              >
                {importing
                  ? <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  : <Upload className="h-4 w-4 mr-2" />}
                {importing ? "Importando..." : "Selecionar arquivo"}
              </Button>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
