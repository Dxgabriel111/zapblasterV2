import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  Send, CheckCheck, Eye, AlertTriangle, Megaphone, Plug,
  TrendingUp, TrendingDown, Rocket, ArrowRight,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableHeader, TableBody, TableHead, TableRow, TableCell,
} from "@/components/ui/table";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as ReTooltip,
  ResponsiveContainer, PieChart, Pie, Cell, Legend,
} from "recharts";
import { supabase } from "@/integrations/supabase/client";

// --- types ---
interface DispatchRow { status: string; sent_at: string | null; }
interface CampaignRow {
  id: string; name: string; status: string; created_at: string;
  dispatches: { status: string }[];
}

const PERIODS: { value: string; label: string; days: number }[] = [
  { value: "1", label: "Hoje", days: 1 },
  { value: "7", label: "7 dias", days: 7 },
  { value: "30", label: "30 dias", days: 30 },
  { value: "90", label: "90 dias", days: 90 },
];

const DONUT_COLORS: Record<string, string> = {
  pending: "hsl(var(--muted-foreground))",
  sending: "hsl(var(--primary))",
  sent: "hsl(217, 91%, 60%)",
  delivered: "hsl(142, 71%, 45%)",
  read: "hsl(142, 71%, 32%)",
  failed: "hsl(0, 84%, 60%)",
};

function dateKey(d: Date) {
  return d.toISOString().slice(0, 10);
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [period, setPeriod] = useState("30");
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [dispatches, setDispatches] = useState<DispatchRow[]>([]);
  const [prevDispatches, setPrevDispatches] = useState<DispatchRow[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [connectionStatus, setConnectionStatus] = useState("disconnected");
  const [loading, setLoading] = useState(true);

  const days = PERIODS.find((p) => p.value === period)?.days || 30;
  const since = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - days);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }, [days]);
  const prevSince = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - days * 2);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }, [days]);

  // Load workspace + real-time connection status
  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;

    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setLoading(false); return; }
      const { data } = await supabase.from("profiles").select("workspace_id").eq("id", user.id).maybeSingle();
      if (data?.workspace_id) {
        setWorkspaceId(data.workspace_id);
        const { data: ws } = await supabase
          .from("workspaces")
          .select("connection_status")
          .eq("id", data.workspace_id)
          .maybeSingle();
        setConnectionStatus(ws?.connection_status === "connected" ? "connected" : "disconnected");

        // Subscribe to real-time changes on this workspace row
        channel = supabase
          .channel(`workspace_connection_${data.workspace_id}`)
          .on(
            "postgres_changes",
            {
              event: "UPDATE",
              schema: "public",
              table: "workspaces",
              filter: `id=eq.${data.workspace_id}`,
            },
            (payload) => {
              const newStatus = (payload.new as { connection_status?: string }).connection_status;
              setConnectionStatus(newStatus === "connected" ? "connected" : "disconnected");
            }
          )
          .subscribe();
      }
      setLoading(false);
    })();

    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  // Fetch dispatches + campaigns
  const fetchData = useCallback(async () => {
    if (!workspaceId) return;

    // Current period dispatches (via campaign workspace)
    const { data: cIds } = await supabase.from("campaigns").select("id").eq("workspace_id", workspaceId);
    const campaignIds = (cIds || []).map((c) => c.id);

    if (campaignIds.length > 0) {
      const { data: d } = await supabase
        .from("dispatches")
        .select("status, sent_at")
        .in("campaign_id", campaignIds);
      setDispatches((d || []) as DispatchRow[]);

      // Prev period — filter client-side for simplicity
      const prevRows = (d || []).filter((r) => {
        if (!r.sent_at) return false;
        return r.sent_at >= prevSince && r.sent_at < since;
      });
      setPrevDispatches(prevRows as DispatchRow[]);
    }

    // Recent campaigns with dispatch counts
    const { data: camps } = await supabase
      .from("campaigns")
      .select("id, name, status, created_at, dispatches(status)")
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false })
      .limit(5);
    setCampaigns((camps || []) as unknown as CampaignRow[]);
  }, [workspaceId, since, prevSince]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Compute KPIs
  const currentDispatches = useMemo(() => {
    return dispatches.filter((d) => {
      if (!d.sent_at) return d.status === "pending" || d.status === "sending";
      return d.sent_at >= since;
    });
  }, [dispatches, since]);

  const totalSent = currentDispatches.filter((d) => ["sent", "delivered", "read"].includes(d.status)).length;
  const totalDelivered = currentDispatches.filter((d) => ["delivered", "read"].includes(d.status)).length;
  const totalRead = currentDispatches.filter((d) => d.status === "read").length;
  const totalFailed = currentDispatches.filter((d) => d.status === "failed").length;
  const totalAll = currentDispatches.length || 1;

  const deliveryRate = totalAll > 0 ? (totalDelivered / totalAll) * 100 : 0;
  const readRate = totalAll > 0 ? (totalRead / totalAll) * 100 : 0;
  const failRate = totalAll > 0 ? (totalFailed / totalAll) * 100 : 0;

  const prevSent = prevDispatches.filter((d) => ["sent", "delivered", "read"].includes(d.status)).length;
  const sentChange = prevSent > 0 ? ((totalSent - prevSent) / prevSent) * 100 : 0;

  const activeCampaigns = campaigns.filter((c) => c.status === "running").length;

  // Line chart data
  const lineData = useMemo(() => {
    const map: Record<string, { date: string; sent: number; delivered: number; failed: number }> = {};
    const now = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const key = dateKey(d);
      map[key] = { date: key, sent: 0, delivered: 0, failed: 0 };
    }
    currentDispatches.forEach((d) => {
      if (!d.sent_at) return;
      const key = d.sent_at.slice(0, 10);
      if (!map[key]) return;
      if (["sent", "delivered", "read"].includes(d.status)) map[key].sent++;
      if (["delivered", "read"].includes(d.status)) map[key].delivered++;
      if (d.status === "failed") map[key].failed++;
    });
    return Object.values(map);
  }, [currentDispatches, days]);

  // Donut data
  const donutData = useMemo(() => {
    const counts: Record<string, number> = { pending: 0, sent: 0, delivered: 0, read: 0, failed: 0 };
    dispatches.forEach((d) => {
      if (d.status in counts) counts[d.status]++;
      else if (d.status === "sending") counts.pending++;
    });
    return Object.entries(counts)
      .filter(([, v]) => v > 0)
      .map(([name, value]) => ({
        name: name === "pending" ? "Pendentes" : name === "sent" ? "Enviados" : name === "delivered" ? "Entregues" : name === "read" ? "Lidos" : "Falhas",
        value,
        key: name,
      }));
  }, [dispatches]);

  if (loading) return null;

  const statusBadge = (status: string) => {
    const map: Record<string, { label: string; cls: string }> = {
      draft: { label: "Rascunho", cls: "text-muted-foreground" },
      running: { label: "Rodando", cls: "text-primary" },
      paused: { label: "Pausado", cls: "text-warning" },
      completed: { label: "Concluído", cls: "text-success" },
      cancelled: { label: "Cancelado", cls: "text-destructive" },
      scheduled: { label: "Agendado", cls: "text-warning" },
    };
    const s = map[status] || { label: status, cls: "" };
    return <Badge variant="outline" className={`${s.cls} text-xs`}>{s.label}</Badge>;
  };

  return (
    <div className="space-y-6">
      {/* Header + filter */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        <Select value={period} onValueChange={setPeriod}>
          <SelectTrigger className="w-[140px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PERIODS.map((p) => (
              <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* Total Enviados */}
        <div className="bg-card rounded-xl border p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-muted-foreground">Total Enviados</span>
            <Send className="h-5 w-5 text-primary" />
          </div>
          <p className="text-3xl font-bold">{totalSent.toLocaleString()}</p>
          {prevSent > 0 && (
            <div className={`flex items-center gap-1 mt-1 text-xs ${sentChange >= 0 ? "text-success" : "text-destructive"}`}>
              {sentChange >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
              {sentChange >= 0 ? "+" : ""}{sentChange.toFixed(1)}% vs período anterior
            </div>
          )}
        </div>

        {/* Taxa de Entrega */}
        <div className="bg-card rounded-xl border p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-muted-foreground">Taxa de Entrega</span>
            <CheckCheck className="h-5 w-5 text-success" />
          </div>
          <p className="text-3xl font-bold">{deliveryRate.toFixed(1)}%</p>
          <div className="mt-2 h-2 bg-muted rounded-full overflow-hidden">
            <div className="h-full bg-success rounded-full transition-all" style={{ width: `${deliveryRate}%` }} />
          </div>
        </div>

        {/* Taxa de Leitura */}
        <div className="bg-card rounded-xl border p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-muted-foreground">Taxa de Leitura</span>
            <Eye className="h-5 w-5 text-primary" />
          </div>
          <p className="text-3xl font-bold">{readRate.toFixed(1)}%</p>
          <div className="mt-2 h-2 bg-muted rounded-full overflow-hidden">
            <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${readRate}%` }} />
          </div>
        </div>

        {/* Taxa de Falha */}
        <div className="bg-card rounded-xl border p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-muted-foreground">Taxa de Falha</span>
            <AlertTriangle className={`h-5 w-5 ${failRate > 10 ? "text-destructive" : "text-warning"}`} />
          </div>
          <p className={`text-3xl font-bold ${failRate > 10 ? "text-destructive" : ""}`}>{failRate.toFixed(1)}%</p>
          {failRate > 10 && (
            <p className="text-xs text-destructive mt-1">⚠ Taxa acima do recomendado</p>
          )}
        </div>

        {/* Campanhas Ativas */}
        <div
          className="bg-card rounded-xl border p-5 cursor-pointer hover:border-primary/30 transition-colors"
          onClick={() => navigate("/campanhas")}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-muted-foreground">Campanhas Ativas</span>
            <Megaphone className="h-5 w-5 text-warning" />
          </div>
          <p className="text-3xl font-bold">{activeCampaigns}</p>
          <p className="text-xs text-primary mt-1 flex items-center gap-1">Ver campanhas <ArrowRight className="h-3 w-3" /></p>
        </div>

        {/* Status Conexão */}
        <div className="bg-card rounded-xl border p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-muted-foreground">Status Conexão</span>
            <Plug className={`h-5 w-5 ${connectionStatus === "connected" ? "text-success" : "text-destructive"}`} />
          </div>
          <Badge
            variant="outline"
            className={connectionStatus === "connected"
              ? "border-success/50 text-success bg-success/10 text-base px-3 py-1"
              : "border-destructive/50 text-destructive bg-destructive/10 text-base px-3 py-1"
            }
          >
            {connectionStatus === "connected" ? "Conectado" : "Desconectado"}
          </Badge>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Line Chart */}
        <div className="lg:col-span-3 bg-card rounded-xl border p-5">
          <h3 className="font-semibold mb-4">Disparos ao longo do tempo</h3>
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={lineData}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(228,12%,18%)" />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 11, fill: "hsl(215,15%,55%)" }}
                tickFormatter={(v: string) => { const d = new Date(v + "T00:00:00"); return `${d.getDate()}/${d.getMonth() + 1}`; }}
              />
              <YAxis tick={{ fontSize: 11, fill: "hsl(215,15%,55%)" }} />
              <ReTooltip
                contentStyle={{ background: "hsl(228,16%,12%)", border: "1px solid hsl(228,12%,18%)", borderRadius: 8 }}
                labelStyle={{ color: "hsl(210,20%,92%)" }}
              />
              <Line type="monotone" dataKey="sent" stroke="hsl(217,91%,60%)" strokeWidth={2} dot={false} name="Enviados" />
              <Line type="monotone" dataKey="delivered" stroke="hsl(142,71%,45%)" strokeWidth={2} dot={false} name="Entregues" />
              <Line type="monotone" dataKey="failed" stroke="hsl(0,84%,60%)" strokeWidth={2} dot={false} name="Falhas" />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Donut Chart */}
        <div className="lg:col-span-2 bg-card rounded-xl border p-5">
          <h3 className="font-semibold mb-4">Distribuição de Status</h3>
          {donutData.length > 0 ? (
            <ResponsiveContainer width="100%" height={280}>
              <PieChart>
                <Pie
                  data={donutData}
                  cx="50%"
                  cy="45%"
                  innerRadius={60}
                  outerRadius={90}
                  paddingAngle={2}
                  dataKey="value"
                >
                  {donutData.map((entry) => (
                    <Cell key={entry.key} fill={DONUT_COLORS[entry.key] || DONUT_COLORS.pending} />
                  ))}
                </Pie>
                <Legend
                  verticalAlign="bottom"
                  formatter={(value: string, entry: { payload?: { value?: number } }) => (
                    <span className="text-xs text-muted-foreground">{value} ({entry.payload?.value})</span>
                  )}
                />
                <ReTooltip
                  contentStyle={{ background: "hsl(228,16%,12%)", border: "1px solid hsl(228,12%,18%)", borderRadius: 8 }}
                />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-[240px] text-sm text-muted-foreground">
              Sem dados
            </div>
          )}
        </div>
      </div>

      {/* Recent Campaigns */}
      <div className="bg-card rounded-xl border overflow-hidden">
        <div className="px-5 py-4 border-b">
          <h3 className="font-semibold">Últimas Campanhas</h3>
        </div>
        {campaigns.length > 0 ? (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead className="text-center">Total</TableHead>
                  <TableHead className="text-center">Enviados</TableHead>
                  <TableHead className="text-center">Entregues</TableHead>
                  <TableHead className="text-center">Falhas</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaigns.map((c) => {
                  const d = c.dispatches || [];
                  const total = d.length;
                  const sent = d.filter((x) => ["sent", "delivered", "read"].includes(x.status)).length;
                  const delivered = d.filter((x) => ["delivered", "read"].includes(x.status)).length;
                  const failed = d.filter((x) => x.status === "failed").length;
                  return (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {new Date(c.created_at).toLocaleDateString("pt-BR")}
                      </TableCell>
                      <TableCell className="text-center">{total}</TableCell>
                      <TableCell className="text-center">{sent}</TableCell>
                      <TableCell className="text-center text-success">{delivered}</TableCell>
                      <TableCell className="text-center text-destructive">{failed}</TableCell>
                      <TableCell className="text-center">{statusBadge(c.status)}</TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" onClick={() => navigate(`/campanhas/${c.id}`)}>
                          Detalhes
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <div className="px-5 py-3 border-t">
              <Button variant="ghost" size="sm" onClick={() => navigate("/campanhas")} className="text-primary">
                Ver todas as campanhas <ArrowRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </>
        ) : (
          <div className="py-10 text-center text-sm text-muted-foreground">Nenhuma campanha criada.</div>
        )}
      </div>
    </div>
  );
}
