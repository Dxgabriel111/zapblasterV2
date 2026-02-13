import { useState, useEffect, useCallback, useRef } from "react";
import * as XLSX from "xlsx";
import {
  ShieldBan, Plus, Upload, Search, Trash2, Loader2, UserX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table, TableHeader, TableBody, TableHead, TableRow, TableCell,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

interface BlacklistEntry {
  id: string;
  phone: string;
  reason: string | null;
  created_at: string;
  added_by: string | null;
}

function normalizePhone(raw: string): string {
  let cleaned = raw.replace(/[\s\-().+]/g, "");
  if (cleaned.length >= 10 && cleaned.length <= 11 && !cleaned.startsWith("55")) {
    cleaned = "55" + cleaned;
  }
  return cleaned;
}

export default function Blacklist() {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [entries, setEntries] = useState<BlacklistEntry[]>([]);
  const [search, setSearch] = useState("");

  // Add form
  const [phone, setPhone] = useState("");
  const [reason, setReason] = useState("");
  const [adding, setAdding] = useState(false);

  // Import
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Remove dialog
  const [removeTarget, setRemoveTarget] = useState<BlacklistEntry | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setLoading(false); return; }
      setUserId(user.id);
      const { data } = await supabase.from("profiles").select("workspace_id").eq("id", user.id).maybeSingle();
      setWorkspaceId(data?.workspace_id || null);
      setLoading(false);
    })();
  }, []);

  const fetchEntries = useCallback(async () => {
    if (!workspaceId) return;
    const { data } = await supabase
      .from("blacklist")
      .select("*")
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false });
    setEntries((data || []) as BlacklistEntry[]);
  }, [workspaceId]);

  useEffect(() => { fetchEntries(); }, [fetchEntries]);

  const addToBlacklist = useCallback(async (phones: { phone: string; reason?: string }[]) => {
    if (!workspaceId) return 0;
    const rows = phones.map((p) => ({
      workspace_id: workspaceId,
      phone: normalizePhone(p.phone),
      reason: p.reason || null,
      added_by: userId,
    }));

    const { data, error } = await supabase.from("blacklist").insert(rows).select("phone");
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return 0;
    }

    // Mark contacts as blacklisted
    const insertedPhones = (data || []).map((r) => r.phone);
    if (insertedPhones.length > 0) {
      await supabase
        .from("contacts")
        .update({ is_blacklisted: true })
        .eq("workspace_id", workspaceId)
        .in("phone", insertedPhones);
    }

    fetchEntries();
    return insertedPhones.length;
  }, [workspaceId, userId, toast, fetchEntries]);

  const handleAdd = async () => {
    if (!phone.trim()) return;
    setAdding(true);
    const count = await addToBlacklist([{ phone: phone.trim(), reason: reason.trim() || undefined }]);
    if (count > 0) {
      toast({ title: "Adicionado", description: "Número adicionado à blacklist." });
      setPhone("");
      setReason("");
    }
    setAdding(false);
  };

  const handleRemove = async () => {
    if (!removeTarget || !workspaceId) return;
    setRemoving(true);

    await supabase.from("blacklist").delete().eq("id", removeTarget.id);

    // Unmark contact
    await supabase
      .from("contacts")
      .update({ is_blacklisted: false })
      .eq("workspace_id", workspaceId)
      .eq("phone", removeTarget.phone);

    toast({ title: "Removido", description: "Número removido da blacklist." });
    setRemoveTarget(null);
    setRemoving(false);
    fetchEntries();
  };

  const processFile = useCallback(async (file: File) => {
    setImporting(true);
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: "array" });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json<Record<string, string>>(sheet, { defval: "" });

        if (!json.length) {
          toast({ title: "Arquivo vazio", variant: "destructive" });
          setImporting(false);
          return;
        }

        const cols = Object.keys(json[0]);
        const phoneCol = cols.find((c) =>
          ["telefone", "phone", "numero", "whatsapp", "celular", "fone", "número"].includes(c.toLowerCase().trim())
        ) || cols[0];

        const phones = json
          .map((row) => ({ phone: String(row[phoneCol] || "").trim() }))
          .filter((p) => p.phone.length > 0);

        const count = await addToBlacklist(phones);
        toast({ title: "Importação concluída", description: `${count} números adicionados à blacklist.` });
      } catch {
        toast({ title: "Erro ao ler arquivo", variant: "destructive" });
      }
      setImporting(false);
    };
    reader.readAsArrayBuffer(file);
  }, [addToBlacklist, toast]);

  const filtered = entries.filter((e) => e.phone.includes(search) || (e.reason || "").toLowerCase().includes(search.toLowerCase()));

  const formatPhone = (p: string) => {
    if (p.length === 13) return `+${p.slice(0, 2)} (${p.slice(2, 4)}) ${p.slice(4, 9)}-${p.slice(9)}`;
    return p;
  };

  if (loading) return null;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Blacklist</h1>

      {/* Add section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Manual */}
        <div className="bg-card rounded-xl border p-5 space-y-4">
          <h3 className="font-semibold flex items-center gap-2">
            <Plus className="h-4 w-4 text-primary" /> Adicionar Manualmente
          </h3>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Número de telefone</Label>
              <Input placeholder="Ex: 81999990000" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Motivo (opcional)</Label>
              <Input placeholder="Ex: Pediu para não receber" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <Button onClick={handleAdd} disabled={adding || !phone.trim()} className="w-full">
              {adding ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <ShieldBan className="h-4 w-4 mr-2" />}
              Adicionar à Blacklist
            </Button>
          </div>
        </div>

        {/* Import */}
        <div className="bg-card rounded-xl border p-5 space-y-4">
          <h3 className="font-semibold flex items-center gap-2">
            <Upload className="h-4 w-4 text-primary" /> Importar Lista
          </h3>
          <div
            className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${dragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"}`}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) processFile(f); }}
            onClick={() => fileRef.current?.click()}
          >
            <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) processFile(f); e.target.value = ""; }} />
            {importing ? (
              <Loader2 className="h-8 w-8 mx-auto animate-spin text-primary" />
            ) : (
              <>
                <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                <p className="text-sm text-muted-foreground">Arraste um .csv ou clique para selecionar</p>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Search + counter */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Buscar por número..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <span className="text-sm text-muted-foreground">{filtered.length} número{filtered.length !== 1 ? "s" : ""} na blacklist</span>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <div className="bg-card rounded-xl border py-16 flex flex-col items-center text-center gap-3">
          <div className="h-14 w-14 rounded-xl bg-muted flex items-center justify-center">
            <UserX className="h-7 w-7 text-muted-foreground" />
          </div>
          <p className="font-medium">Nenhum número na blacklist</p>
          <p className="text-sm text-muted-foreground max-w-sm">
            Números adicionados aqui nunca receberão disparos.
          </p>
        </div>
      ) : (
        <div className="bg-card rounded-xl border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Número</TableHead>
                <TableHead>Motivo</TableHead>
                <TableHead>Data de Adição</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="font-mono text-sm">{formatPhone(e.phone)}</TableCell>
                  <TableCell className="text-muted-foreground">{e.reason || "—"}</TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {new Date(e.created_at).toLocaleDateString("pt-BR")}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setRemoveTarget(e)}
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" /> Remover
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Remove confirmation */}
      <Dialog open={!!removeTarget} onOpenChange={(open) => { if (!open) setRemoveTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remover da Blacklist</DialogTitle>
            <DialogDescription>
              Tem certeza que deseja remover <strong>{removeTarget?.phone}</strong> da blacklist? Este número poderá receber disparos novamente.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoveTarget(null)}>Cancelar</Button>
            <Button variant="destructive" onClick={handleRemove} disabled={removing}>
              {removing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
              Remover
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
