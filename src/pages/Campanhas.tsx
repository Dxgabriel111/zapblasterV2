import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Search, Megaphone, Play, Pause, Eye, Trash2, MoreHorizontal, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

interface Campaign {
  id: string;
  name: string;
  status: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  scheduled_at: string | null;
  message_type: string | null;
  dispatch_total: number;
  dispatch_sent: number;
  dispatch_delivered: number;
  dispatch_failed: number;
}

const STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  draft: { label: "Rascunho", className: "bg-muted text-muted-foreground" },
  scheduled: { label: "Agendada", className: "bg-primary/20 text-primary" },
  running: { label: "Em execução", className: "bg-[hsl(var(--warning))]/20 text-[hsl(var(--warning))]" },
  paused: { label: "Pausada", className: "bg-[hsl(var(--warning))]/20 text-[hsl(var(--warning))]" },
  completed: { label: "Concluída", className: "bg-[hsl(var(--success))]/20 text-[hsl(var(--success))]" },
  cancelled: { label: "Cancelada", className: "bg-destructive/20 text-destructive" },
};

export default function Campanhas() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const permissions = usePermissions();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteAll, setDeleteAll] = useState(false);

  useEffect(() => {
    fetchCampaigns();
  }, []);

  const fetchCampaigns = async () => {
    setLoading(true);
    const { data: camps } = await supabase
      .from("campaigns")
      .select("id, name, status, created_at, started_at, completed_at, scheduled_at, message_type")
      .order("created_at", { ascending: false });

    if (!camps) { setLoading(false); return; }

    // Get dispatch counts per campaign
    const campaignIds = camps.map((c) => c.id);
    let dispatchMap: Record<string, { total: number; sent: number; delivered: number; failed: number }> = {};

    if (campaignIds.length > 0) {
      const { data: dispatches } = await supabase
        .from("dispatches")
        .select("campaign_id, status")
        .in("campaign_id", campaignIds);

      if (dispatches) {
        dispatches.forEach((d) => {
          if (!dispatchMap[d.campaign_id]) dispatchMap[d.campaign_id] = { total: 0, sent: 0, delivered: 0, failed: 0 };
          dispatchMap[d.campaign_id].total++;
          if (d.status !== "pending") dispatchMap[d.campaign_id].sent++;
          if (["delivered", "read"].includes(d.status)) dispatchMap[d.campaign_id].delivered++;
          if (d.status === "failed") dispatchMap[d.campaign_id].failed++;
        });
      }
    }

    setCampaigns(
      camps.map((c) => ({
        ...c,
        dispatch_total: dispatchMap[c.id]?.total || 0,
        dispatch_sent: dispatchMap[c.id]?.sent || 0,
        dispatch_delivered: dispatchMap[c.id]?.delivered || 0,
        dispatch_failed: dispatchMap[c.id]?.failed || 0,
      }))
    );
    setLoading(false);
  };

  const filtered = useMemo(() => {
    let list = campaigns;
    if (statusFilter !== "all") list = list.filter((c) => c.status === statusFilter);
    if (search.trim()) {
      const s = search.toLowerCase();
      list = list.filter((c) => c.name.toLowerCase().includes(s));
    }
    return list;
  }, [campaigns, statusFilter, search]);

  const handlePause = async (id: string) => {
    await supabase.from("campaigns").update({ status: "paused" }).eq("id", id);
    toast({ title: "Campanha pausada", variant: "info" as any });
    fetchCampaigns();
  };

  const handleResume = async (id: string) => {
    await supabase.from("campaigns").update({ status: "running" }).eq("id", id);
    supabase.functions.invoke("process-campaign", { body: { campaignId: id } }).catch(console.error);
    toast({ title: "Campanha retomada", variant: "success" as any });
    fetchCampaigns();
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    // Delete dispatches first, then campaign
    await supabase.from("dispatches").delete().eq("campaign_id", deleteId);
    await supabase.from("campaigns").delete().eq("id", deleteId);
    toast({ title: "Campanha excluída" });
    setDeleteId(null);
    fetchCampaigns();
  };

  const handleDeleteAll = async () => {
    const ids = campaigns.map((c) => c.id);
    if (ids.length === 0) return;
    await supabase.from("dispatches").delete().in("campaign_id", ids);
    await supabase.from("campaigns").delete().in("id", ids);
    toast({ title: `${ids.length} campanha${ids.length !== 1 ? "s" : ""} excluída${ids.length !== 1 ? "s" : ""}` });
    setDeleteAll(false);
    fetchCampaigns();
  };

  const statusBadge = (status: string) => {
    const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.draft;
    return <Badge className={cfg.className}>{cfg.label}</Badge>;
  };

  const counts = useMemo(() => {
    const m: Record<string, number> = { all: campaigns.length };
    campaigns.forEach((c) => { m[c.status] = (m[c.status] || 0) + 1; });
    return m;
  }, [campaigns]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Campanhas</h1>
          <p className="text-muted-foreground text-sm mt-1">{campaigns.length} campanha{campaigns.length !== 1 ? "s" : ""} no total</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {permissions.canCreateCampaigns && campaigns.length > 0 && (
            <Button variant="destructive" size="lg" className="flex-1 sm:flex-none" onClick={() => setDeleteAll(true)}>
              <Trash2 className="h-4 w-4 mr-2" /> Excluir Todas
            </Button>
          )}
          {permissions.canCreateCampaigns && (
            <Button onClick={() => navigate("/campanhas/nova")} size="lg" className="flex-1 sm:flex-none">
              <Plus className="h-4 w-4 mr-2" /> Nova Campanha
            </Button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar campanha..." className="pl-9 bg-secondary border-border" />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-48 bg-secondary border-border">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos ({counts.all || 0})</SelectItem>
            <SelectItem value="draft">Rascunho ({counts.draft || 0})</SelectItem>
            <SelectItem value="scheduled">Agendada ({counts.scheduled || 0})</SelectItem>
            <SelectItem value="running">Em execução ({counts.running || 0})</SelectItem>
            <SelectItem value="paused">Pausada ({counts.paused || 0})</SelectItem>
            <SelectItem value="completed">Concluída ({counts.completed || 0})</SelectItem>
            <SelectItem value="cancelled">Cancelada ({counts.cancelled || 0})</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Table or Empty */}
      {filtered.length === 0 ? (
        <Card className="border-border">
          <CardContent className="py-16 text-center">
            <Megaphone className="h-14 w-14 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-medium text-foreground mb-1">
              {campaigns.length === 0 ? "Nenhuma campanha criada" : "Nenhuma campanha encontrada"}
            </h3>
            <p className="text-muted-foreground text-sm">
              {campaigns.length === 0
                ? "Crie sua primeira campanha para começar a disparar mensagens!"
                : "Tente alterar os filtros."}
            </p>
            {campaigns.length === 0 && permissions.canCreateCampaigns && (
              <Button onClick={() => navigate("/campanhas/nova")} className="mt-4">
                <Plus className="h-4 w-4 mr-2" /> Criar Campanha
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card className="border-border">
          <CardContent className="p-0">
            <div className="rounded-lg overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-secondary/50">
                    <TableHead>Nome</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right hidden sm:table-cell">Contatos</TableHead>
                    <TableHead className="text-right hidden sm:table-cell">Enviados</TableHead>
                    <TableHead className="text-right hidden md:table-cell">Entregues</TableHead>
                    <TableHead className="text-right hidden md:table-cell">Falhas</TableHead>
                    <TableHead className="hidden lg:table-cell">Criada em</TableHead>
                    <TableHead className="w-12" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((c) => (
                    <TableRow key={c.id} className="cursor-pointer hover:bg-muted/30" onClick={() => navigate(`/campanhas/${c.id}`)}>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell>{statusBadge(c.status)}</TableCell>
                      <TableCell className="text-right hidden sm:table-cell">{c.dispatch_total}</TableCell>
                      <TableCell className="text-right text-primary hidden sm:table-cell">{c.dispatch_sent}</TableCell>
                      <TableCell className="text-right text-[hsl(var(--success))] hidden md:table-cell">{c.dispatch_delivered}</TableCell>
                      <TableCell className="text-right text-destructive hidden md:table-cell">{c.dispatch_failed}</TableCell>
                      <TableCell className="text-muted-foreground hidden lg:table-cell">
                        {format(new Date(c.created_at), "dd/MM/yyyy", { locale: ptBR })}
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => navigate(`/campanhas/${c.id}`)}>
                              <Eye className="h-4 w-4 mr-2" /> Ver detalhes
                            </DropdownMenuItem>
                            {permissions.canExecuteCampaigns && c.status === "running" && (
                              <DropdownMenuItem onClick={() => handlePause(c.id)}>
                                <Pause className="h-4 w-4 mr-2" /> Pausar
                              </DropdownMenuItem>
                            )}
                            {permissions.canExecuteCampaigns && c.status === "paused" && (
                              <DropdownMenuItem onClick={() => handleResume(c.id)}>
                                <Play className="h-4 w-4 mr-2" /> Retomar
                              </DropdownMenuItem>
                            )}
                            {permissions.canExecuteCampaigns && c.status === "draft" && (
                              <DropdownMenuItem onClick={async () => {
                                await supabase.from("campaigns").update({ status: "running", started_at: new Date().toISOString() }).eq("id", c.id);
                                supabase.functions.invoke("process-campaign", { body: { campaignId: c.id } }).catch(console.error);
                                toast({ title: "Campanha iniciada!", variant: "success" as any });
                                navigate(`/campanhas/${c.id}`);
                              }}>
                                <Rocket className="h-4 w-4 mr-2" /> Iniciar
                              </DropdownMenuItem>
                            )}
                            {permissions.canCreateCampaigns && (
                              <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteId(c.id)}>
                                <Trash2 className="h-4 w-4 mr-2" /> Excluir
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Delete all confirmation */}
      <AlertDialog open={deleteAll} onOpenChange={(open) => !open && setDeleteAll(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir todas as campanhas?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. As {campaigns.length} campanha{campaigns.length !== 1 ? "s" : ""} e todos os seus disparos serão removidos permanentemente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteAll} className="bg-destructive hover:bg-destructive/90">
              Excluir Todas
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir campanha?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. A campanha e todos os seus disparos serão removidos permanentemente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive hover:bg-destructive/90">
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
