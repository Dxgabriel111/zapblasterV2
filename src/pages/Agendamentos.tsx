import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  CalendarIcon, Clock, Plus, Pencil, Trash2, Loader2,
  CalendarClock, AlertCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  Table, TableHeader, TableBody, TableHead, TableRow, TableCell,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

interface CampaignOption {
  id: string;
  name: string;
  status: string;
  scheduled_at: string | null;
}

interface ScheduledCampaign extends CampaignOption {
  dispatchCount: number;
}

const RECURRENCE_OPTIONS = [
  { value: "none", label: "Nenhuma" },
  { value: "daily", label: "Diária" },
  { value: "weekly", label: "Semanal" },
  { value: "monthly", label: "Mensal" },
];

export default function Agendamentos() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Form
  const [draftCampaigns, setDraftCampaigns] = useState<CampaignOption[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState("");
  const [date, setDate] = useState<Date | undefined>(undefined);
  const [time, setTime] = useState("09:00");
  const [recurrence, setRecurrence] = useState("none");
  const [scheduling, setScheduling] = useState(false);

  // Tables
  const [activeCampaigns, setActiveCampaigns] = useState<ScheduledCampaign[]>([]);
  const [historyCampaigns, setHistoryCampaigns] = useState<ScheduledCampaign[]>([]);

  // Cancel modal
  const [cancelTarget, setCancelTarget] = useState<ScheduledCampaign | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setLoading(false); return; }
      const { data } = await supabase.from("profiles").select("workspace_id").eq("id", user.id).maybeSingle();
      setWorkspaceId(data?.workspace_id || null);
      setLoading(false);
    })();
  }, []);

  const fetchData = useCallback(async () => {
    if (!workspaceId) return;

    // Draft campaigns for the dropdown
    const { data: drafts } = await supabase
      .from("campaigns")
      .select("id, name, status, scheduled_at")
      .eq("workspace_id", workspaceId)
      .eq("status", "draft")
      .order("created_at", { ascending: false });
    setDraftCampaigns((drafts || []) as CampaignOption[]);

    // Scheduled (active)
    const { data: scheduled } = await supabase
      .from("campaigns")
      .select("id, name, status, scheduled_at, dispatches(id)")
      .eq("workspace_id", workspaceId)
      .eq("status", "scheduled")
      .order("scheduled_at", { ascending: true });
    setActiveCampaigns(
      (scheduled || []).map((c: Record<string, unknown>) => ({
        id: c.id as string,
        name: c.name as string,
        status: c.status as string,
        scheduled_at: c.scheduled_at as string | null,
        dispatchCount: Array.isArray(c.dispatches) ? c.dispatches.length : 0,
      }))
    );

    // History (completed/cancelled that had a scheduled_at)
    const { data: history } = await supabase
      .from("campaigns")
      .select("id, name, status, scheduled_at, dispatches(id)")
      .eq("workspace_id", workspaceId)
      .in("status", ["completed", "cancelled"])
      .not("scheduled_at", "is", null)
      .order("scheduled_at", { ascending: false })
      .limit(20);
    setHistoryCampaigns(
      (history || []).map((c: Record<string, unknown>) => ({
        id: c.id as string,
        name: c.name as string,
        status: c.status as string,
        scheduled_at: c.scheduled_at as string | null,
        dispatchCount: Array.isArray(c.dispatches) ? c.dispatches.length : 0,
      }))
    );
  }, [workspaceId]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Realtime: refresh lists whenever any campaign in the workspace changes status
  useEffect(() => {
    if (!workspaceId) return;

    const channel = supabase
      .channel(`agendamentos-campaigns-${workspaceId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "campaigns",
          filter: `workspace_id=eq.${workspaceId}`,
        },
        () => { fetchData(); }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [workspaceId, fetchData]);

  // Polling fallback: while there are active scheduled campaigns, refresh every 15s
  // (catches cases where realtime is not configured in the Supabase project)
  useEffect(() => {
    if (!workspaceId || activeCampaigns.length === 0) return;

    const interval = setInterval(() => { fetchData(); }, 15_000);
    return () => clearInterval(interval);
  }, [workspaceId, activeCampaigns.length, fetchData]);

  const handleSchedule = async () => {
    if (!selectedCampaignId || !date) {
      toast({ title: "Preencha os campos", description: "Selecione uma campanha e uma data.", variant: "destructive" });
      return;
    }

    setScheduling(true);

    const [hours, minutes] = time.split(":").map(Number);
    const scheduledDate = new Date(date);
    scheduledDate.setHours(hours, minutes, 0, 0);

    const { error } = await supabase
      .from("campaigns")
      .update({ scheduled_at: scheduledDate.toISOString(), status: "scheduled" })
      .eq("id", selectedCampaignId);

    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Agendado!", description: `Campanha agendada para ${format(scheduledDate, "dd/MM/yyyy 'às' HH:mm")}.` });
      setSelectedCampaignId("");
      setDate(undefined);
      setTime("09:00");
      setRecurrence("none");
      fetchData();
    }
    setScheduling(false);
  };

  const handleCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    await supabase.from("campaigns").update({ status: "cancelled" }).eq("id", cancelTarget.id);
    toast({ title: "Cancelado", description: `"${cancelTarget.name}" foi cancelado.` });
    setCancelTarget(null);
    setCancelling(false);
    fetchData();
  };

  const formatScheduledAt = (iso: string | null) => {
    if (!iso) return "—";
    return format(new Date(iso), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR });
  };

  if (loading) return null;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Agendamentos</h1>

      {/* Create Schedule Card */}
      <div className="bg-card rounded-xl border p-6 space-y-5">
        <h2 className="font-semibold flex items-center gap-2">
          <CalendarClock className="h-5 w-5 text-primary" />
          Novo Agendamento
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Campaign select */}
          <div className="space-y-2 sm:col-span-2">
            <Label>Campanha</Label>
            <div className="flex gap-2">
              <Select value={selectedCampaignId} onValueChange={setSelectedCampaignId}>
                <SelectTrigger className="flex-1">
                  <SelectValue placeholder="Selecionar campanha..." />
                </SelectTrigger>
                <SelectContent>
                  {draftCampaigns.length === 0 ? (
                    <div className="px-3 py-2 text-sm text-muted-foreground">Nenhum rascunho</div>
                  ) : (
                    draftCampaigns.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              <Button variant="outline" size="icon" onClick={() => navigate("/campanhas/nova")} title="Criar nova campanha">
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Date picker */}
          <div className="space-y-2">
            <Label>Data</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className={cn("w-full justify-start text-left font-normal", !date && "text-muted-foreground")}
                >
                  <CalendarIcon className="h-4 w-4 mr-2" />
                  {date ? format(date, "dd/MM/yyyy") : "Selecionar data"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={date}
                  onSelect={setDate}
                  disabled={(d) => d < new Date(new Date().setHours(0, 0, 0, 0))}
                  initialFocus
                  className="p-3 pointer-events-auto"
                />
              </PopoverContent>
            </Popover>
          </div>

          {/* Time picker */}
          <div className="space-y-2">
            <Label>Horário</Label>
            <div className="relative">
              <Clock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-4">
          {/* Recurrence */}
          <div className="space-y-2">
            <Label>Recorrência</Label>
            <Select value={recurrence} onValueChange={setRecurrence}>
              <SelectTrigger className="w-full sm:w-[160px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RECURRENCE_OPTIONS.map((r) => (
                  <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="text-xs text-muted-foreground sm:self-center">
            Fuso: America/Sao_Paulo (BRT)
          </div>

          <div className="sm:ml-auto">
            <Button className="w-full sm:w-auto" onClick={handleSchedule} disabled={scheduling || !selectedCampaignId || !date}>
              {scheduling ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CalendarClock className="h-4 w-4 mr-2" />}
              Agendar Disparo
            </Button>
          </div>
        </div>
      </div>

      {/* Active Schedules */}
      <div className="bg-card rounded-xl border overflow-hidden">
        <div className="px-5 py-4 border-b">
          <h3 className="font-semibold">Agendamentos Ativos</h3>
        </div>

        {activeCampaigns.length === 0 ? (
          <div className="py-14 text-center space-y-3">
            <div className="h-14 w-14 rounded-xl bg-muted flex items-center justify-center mx-auto">
              <CalendarClock className="h-7 w-7 text-muted-foreground" />
            </div>
            <p className="text-muted-foreground text-sm">Nenhum agendamento ativo. Agende seu primeiro disparo!</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Campanha</TableHead>
                <TableHead>Data/Hora Agendada</TableHead>
                <TableHead className="text-center hidden sm:table-cell">Contatos</TableHead>
                <TableHead className="hidden md:table-cell">Recorrência</TableHead>
                <TableHead className="text-center">Status</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {activeCampaigns.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.name}</TableCell>
                  <TableCell>{formatScheduledAt(c.scheduled_at)}</TableCell>
                  <TableCell className="text-center hidden sm:table-cell">{c.dispatchCount}</TableCell>
                  <TableCell className="text-muted-foreground hidden md:table-cell">—</TableCell>
                  <TableCell className="text-center">
                    <Badge variant="outline" className="border-warning/50 text-warning text-xs">Agendado</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => navigate(`/campanhas/${c.id}`)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-destructive hover:text-destructive"
                        onClick={() => setCancelTarget(c)}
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

      {/* History */}
      {historyCampaigns.length > 0 && (
        <div className="bg-card rounded-xl border overflow-hidden">
          <div className="px-5 py-4 border-b">
            <h3 className="font-semibold">Histórico</h3>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Campanha</TableHead>
                <TableHead>Data/Hora</TableHead>
                <TableHead className="text-center hidden sm:table-cell">Contatos</TableHead>
                <TableHead className="text-center">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {historyCampaigns.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.name}</TableCell>
                  <TableCell>{formatScheduledAt(c.scheduled_at)}</TableCell>
                  <TableCell className="text-center hidden sm:table-cell">{c.dispatchCount}</TableCell>
                  <TableCell className="text-center">
                    {c.status === "completed" ? (
                      <Badge variant="outline" className="border-success/50 text-success text-xs">Executado</Badge>
                    ) : (
                      <Badge variant="outline" className="text-muted-foreground text-xs">Cancelado</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Cancel Confirmation */}
      <Dialog open={!!cancelTarget} onOpenChange={(open) => { if (!open) setCancelTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-destructive" />
              Cancelar Agendamento
            </DialogTitle>
            <DialogDescription>
              Tem certeza que deseja cancelar o agendamento da campanha <strong>"{cancelTarget?.name}"</strong>? Esta ação não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelTarget(null)}>Voltar</Button>
            <Button variant="destructive" onClick={handleCancel} disabled={cancelling}>
              {cancelling ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
              Sim, Cancelar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
