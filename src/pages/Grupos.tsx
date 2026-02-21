import { useState, useCallback } from "react";
import {
  RefreshCw, Loader2, Search, Download, UserPlus, Users, CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table, TableHeader, TableBody, TableHead, TableRow, TableCell,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import * as uazapi from "@/services/uazapi";
import { useEffect } from "react";

interface Group {
  id: string;
  name: string;
  participants: number;
}

export default function Grupos() {
  const { toast } = useToast();
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(false);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("profiles")
        .select("workspace_id")
        .eq("id", user.id)
        .maybeSingle();
      setWorkspaceId(data?.workspace_id || null);
    }
    load();
  }, []);

  const handleFetch = useCallback(async () => {
    setLoading(true);
    try {
      const res = await uazapi.getGroups();
      const rawList: Record<string, unknown>[] = res?.groups || res?.data || (Array.isArray(res) ? res : []);
      if (rawList.length > 0) {
        console.log("[Grupos] Estrutura do primeiro grupo:", JSON.stringify(rawList[0], null, 2));
      }
      const list: Group[] = rawList.map((g) => {
        const jid = String(g.JID || "");
        const name = String(g.Name || "") || "Sem nome";
        return { id: jid, name, participants: 0 };
      });
      setGroups(list.sort((a, b) => a.name.localeCompare(b.name)));
      setLastSync(new Date());
      setSelected(new Set());
    } catch (err: unknown) {
      const msg = err instanceof Error && err.message === "API_NOT_CONFIGURED"
        ? "Configure a API Uazapi na página de Conexão primeiro."
        : err instanceof Error ? err.message : "Erro desconhecido";
      toast({ title: "Erro ao buscar grupos", description: msg, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const filtered = groups.filter((g) =>
    g.name.toLowerCase().includes(search.toLowerCase()) ||
    g.id.toLowerCase().includes(search.toLowerCase())
  );

  const toggleSelectAll = () => {
    if (selected.size === filtered.length) setSelected(new Set());
    else setSelected(new Set(filtered.map((g) => g.id)));
  };

  const toggleSelect = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
  };

  const handleExport = useCallback(() => {
    const rows = [["Nome", "ID"].join(",")];
    groups.filter((g) => selected.has(g.id)).forEach((g) => {
      rows.push([`"${g.name}"`, g.id].join(","));
    });
    const blob = new Blob([rows.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "grupos.csv";
    a.click();
    URL.revokeObjectURL(url);
  }, [groups, selected]);

  const handleAddToContacts = useCallback(async () => {
    if (!workspaceId || selected.size === 0) return;
    setAdding(true);
    const rows = groups
      .filter((g) => selected.has(g.id))
      .map((g) => ({
        workspace_id: workspaceId,
        phone: g.id,
        name: g.name,
        source: "grupo",
      }));

    const { error, data } = await supabase.from("contacts").insert(rows).select("id");
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Sucesso", description: `${data?.length || 0} grupos adicionados aos contatos.` });
    }
    setAdding(false);
  }, [groups, selected, workspaceId, toast]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Grupos</h1>

      {/* Sync card */}
      <div className="bg-card rounded-xl border p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div>
          <p className="font-medium">Sincronizar grupos do WhatsApp</p>
          <p className="text-sm text-muted-foreground mt-1">
            Última sincronização:{" "}
            {lastSync
              ? lastSync.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
              : "nunca"}
          </p>
        </div>
        <Button size="lg" onClick={handleFetch} disabled={loading}>
          {loading ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4 mr-2" />
          )}
          Puxar Grupos do WhatsApp
        </Button>
      </div>

      {/* Empty state */}
      {!loading && groups.length === 0 && (
        <div className="bg-card rounded-xl border p-16 flex flex-col items-center text-center gap-4">
          <div className="h-16 w-16 rounded-2xl bg-muted flex items-center justify-center">
            <Users className="h-8 w-8 text-muted-foreground" />
          </div>
          <div>
            <p className="font-medium">Nenhum grupo encontrado</p>
            <p className="text-sm text-muted-foreground mt-1">
              Certifique-se de que o WhatsApp está conectado.
            </p>
          </div>
        </div>
      )}

      {/* Groups table */}
      {groups.length > 0 && (
        <>
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar por nome ou ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <Button variant="outline" size="sm" onClick={handleExport} disabled={selected.size === 0}>
              <Download className="h-4 w-4 mr-1" />
              Exportar IDs Selecionados
            </Button>
            <Button size="sm" onClick={handleAddToContacts} disabled={selected.size === 0 || adding}>
              {adding ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <UserPlus className="h-4 w-4 mr-1" />}
              Enviar para Contatos
            </Button>
          </div>

          <p className="text-sm text-muted-foreground">
            {selected.size > 0 ? `${selected.size} selecionados de ` : ""}{filtered.length} grupo{filtered.length !== 1 ? "s" : ""}
          </p>

          <div className="bg-card rounded-xl border overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      checked={filtered.length > 0 && selected.size === filtered.length}
                      onCheckedChange={toggleSelectAll}
                    />
                  </TableHead>
                  <TableHead>Nome do Grupo</TableHead>
                  <TableHead>ID do Grupo</TableHead>
                  <TableHead className="text-center">Participantes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((g) => (
                  <TableRow key={g.id} data-state={selected.has(g.id) ? "selected" : undefined}>
                    <TableCell>
                      <Checkbox checked={selected.has(g.id)} onCheckedChange={() => toggleSelect(g.id)} />
                    </TableCell>
                    <TableCell className="font-medium">{g.name}</TableCell>
                    <TableCell className="font-mono text-sm text-muted-foreground">{g.id}</TableCell>
                    <TableCell className="text-center">{g.participants}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
