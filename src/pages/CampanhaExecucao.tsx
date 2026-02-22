import { useEffect, useState, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  Play, Pause, Square, BarChart3, Loader2,
  CheckCircle2, XCircle, Clock, Send, AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useDispatchEngine, type DispatchLogEntry } from "@/hooks/useDispatchEngine";

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatPhone(phone: string) {
  if (phone.length === 13) return `+${phone.slice(0, 2)} (${phone.slice(2, 4)}) ${phone.slice(4, 9)}-${phone.slice(9)}`;
  if (phone.length === 12) return `+${phone.slice(0, 2)} (${phone.slice(2, 4)}) ${phone.slice(4, 8)}-${phone.slice(8)}`;
  return phone;
}

const statusConfig: Record<string, { label: string; className: string }> = {
  running: { label: "Em execução", className: "border-primary/50 text-primary bg-primary/10 animate-pulse" },
  paused: { label: "Pausado", className: "border-warning/50 text-warning bg-warning/10" },
  completed: { label: "Concluído", className: "border-success/50 text-success bg-success/10" },
  cancelled: { label: "Cancelado", className: "border-muted-foreground/50 text-muted-foreground" },
  draft: { label: "Rascunho", className: "border-muted-foreground/50 text-muted-foreground" },
  scheduled: { label: "Agendado", className: "border-warning/50 text-warning bg-warning/10" },
};

export default function CampanhaExecucao() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [campaignName, setCampaignName] = useState("");
  const [loading, setLoading] = useState(true);
  const [logFilter, setLogFilter] = useState("all");
  const [delayMin, setDelayMin] = useState(8);
  const [delayMax, setDelayMax] = useState(25);
  const [nextDispatchIn, setNextDispatchIn] = useState<number | null>(null);
  const prevLogsLenRef = useRef(0);
  const logContainerRef = useRef<HTMLDivElement>(null);

  const engine = useDispatchEngine(id);
  const { running, campaignStatus, setCampaignStatus, currentPhone, logs, stats, elapsedSeconds } = engine;

  // Load campaign info
  useEffect(() => {
    if (!id) return;
    async function load() {
      const { data } = await supabase
        .from("campaigns")
        .select("name, status, delay_min, delay_max")
        .eq("id", id)
        .maybeSingle();

      if (data) {
        setCampaignName(data.name);
        setCampaignStatus(data.status);
        setDelayMin(data.delay_min ?? 8);
        setDelayMax(data.delay_max ?? 25);
      }
      setLoading(false);
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // When a new dispatch is completed, start a countdown for the next one
  useEffect(() => {
    if (!running) {
      setNextDispatchIn(null);
      prevLogsLenRef.current = logs.length;
      return;
    }
    if (logs.length > prevLogsLenRef.current) {
      const delay = Math.round(delayMin + Math.random() * (delayMax - delayMin));
      setNextDispatchIn(delay);
    }
    prevLogsLenRef.current = logs.length;
  }, [logs.length, running, delayMin, delayMax]);

  // When currently sending, clear countdown
  useEffect(() => {
    if (currentPhone) setNextDispatchIn(null);
  }, [currentPhone]);

  // Countdown tick
  useEffect(() => {
    if (nextDispatchIn === null || nextDispatchIn <= 0) return;
    const timer = setInterval(() => {
      setNextDispatchIn((n) => (n !== null && n > 1 ? n - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [nextDispatchIn]);

  // Auto-scroll logs
  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = 0;
    }
  }, [logs.length]);

  const progress = stats.total > 0 ? ((stats.sent + stats.delivered + stats.failed) / stats.total) * 100 : 0;
  const processed = stats.sent + stats.delivered + stats.failed;

  const filteredLogs = logs.filter((l) => {
    if (logFilter === "success") return l.status === "sent";
    if (logFilter === "failed") return l.status === "failed";
    return true;
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const isPaused = campaignStatus === "paused";
  const isRunning = campaignStatus === "running";
  const isCompleted = campaignStatus === "completed";
  const isCancelled = campaignStatus === "cancelled";
  const isFinished = isCompleted || isCancelled;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">{campaignName}</h1>
          <Badge variant="outline" className={statusConfig[campaignStatus]?.className || ""}>
            {statusConfig[campaignStatus]?.label || campaignStatus}
          </Badge>
        </div>

        <div className="flex gap-2">
          {isPaused && (
            <Button className="bg-success hover:bg-success/90 text-success-foreground" onClick={engine.resume}>
              <Play className="h-4 w-4 mr-2" />
              Retomar
            </Button>
          )}
          {isRunning && (
            <Button variant="outline" className="border-warning/50 text-warning hover:bg-warning/10" onClick={engine.pause}>
              <Pause className="h-4 w-4 mr-2" />
              Pausar
            </Button>
          )}
          {(isRunning || isPaused) && (
            <Button variant="destructive" onClick={engine.cancel}>
              <Square className="h-4 w-4 mr-2" />
              Cancelar
            </Button>
          )}
          {isFinished && (
            <Button onClick={() => navigate("/relatorios")}>
              <BarChart3 className="h-4 w-4 mr-2" />
              Ver Relatório
            </Button>
          )}
          {!isRunning && !isPaused && !isFinished && (
            <Button onClick={engine.startEngine}>
              <Play className="h-4 w-4 mr-2" />
              Iniciar
            </Button>
          )}
        </div>
      </div>

      {/* Progress */}
      <div className="bg-card rounded-xl border p-6 space-y-5">
        <div className="space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Progresso</span>
            <span className="font-mono font-medium">{progress.toFixed(1)}%</span>
          </div>
          <Progress value={progress} className="h-3" />
          <p className="text-sm text-muted-foreground">
            {processed} de {stats.total} enviados ({progress.toFixed(1)}%)
          </p>
        </div>

        {/* Stats mini-cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-background rounded-lg border p-3 text-center">
            <CheckCircle2 className="h-5 w-5 text-success mx-auto mb-1" />
            <p className="text-xl font-bold">{stats.sent}</p>
            <p className="text-xs text-muted-foreground">Enviados</p>
          </div>
          <div className="bg-background rounded-lg border p-3 text-center">
            <Send className="h-5 w-5 text-primary mx-auto mb-1" />
            <p className="text-xl font-bold">{stats.delivered}</p>
            <p className="text-xs text-muted-foreground">Entregues</p>
          </div>
          <div className="bg-background rounded-lg border p-3 text-center">
            <XCircle className="h-5 w-5 text-destructive mx-auto mb-1" />
            <p className="text-xl font-bold">{stats.failed}</p>
            <p className="text-xs text-muted-foreground">Falhas</p>
          </div>
          <div className="bg-background rounded-lg border p-3 text-center">
            <Clock className="h-5 w-5 text-muted-foreground mx-auto mb-1" />
            <p className="text-xl font-bold">{stats.pending}</p>
            <p className="text-xs text-muted-foreground">Pendentes</p>
          </div>
        </div>

        {/* Timing info */}
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
          <span>Tempo decorrido: <strong className="text-foreground font-mono">{formatDuration(elapsedSeconds)}</strong></span>
          <span>
            Próximo envio em:{" "}
            <strong className="text-foreground font-mono">
              {currentPhone
                ? "Enviando..."
                : nextDispatchIn !== null && nextDispatchIn > 0
                ? `${nextDispatchIn}s`
                : nextDispatchIn === 0 && running
                ? "Em breve..."
                : "—"}
            </strong>
          </span>
        </div>

        {isRunning && currentPhone && (
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <span className="text-muted-foreground">
              Enviando agora para: <strong className="text-foreground">{formatPhone(currentPhone)}</strong>
            </span>
          </div>
        )}
      </div>

      {/* Real-time Log */}
      <div className="bg-card rounded-xl border overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b">
          <h3 className="font-semibold text-sm">Log de Envios</h3>
          <Select value={logFilter} onValueChange={setLogFilter}>
            <SelectTrigger className="w-[130px] h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              <SelectItem value="success">Sucesso</SelectItem>
              <SelectItem value="failed">Falhas</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div ref={logContainerRef} className="max-h-[360px] overflow-y-auto divide-y divide-border">
          {filteredLogs.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              {logs.length === 0 ? "Nenhum envio realizado ainda." : "Nenhum log encontrado para este filtro."}
            </div>
          ) : (
            filteredLogs.map((log, i) => (
              <LogRow key={`${log.id}-${i}`} log={log} />
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function LogRow({ log }: { log: DispatchLogEntry }) {
  const time = log.timestamp.toLocaleTimeString("pt-BR");
  return (
    <div className="flex items-center gap-2 px-3 sm:px-5 py-2.5 text-sm">
      <span className="text-xs text-muted-foreground font-mono w-16 sm:w-20 shrink-0">{time}</span>
      <span className="font-mono text-xs truncate min-w-0 flex-1 sm:flex-none sm:w-40 shrink-0">{formatPhone(log.phone)}</span>
      <span className="truncate text-muted-foreground hidden sm:block sm:w-28 shrink-0">{log.contactName || "—"}</span>
      {log.status === "sent" && (
        <Badge variant="outline" className="border-success/50 text-success text-xs shrink-0">
          <CheckCircle2 className="h-3 w-3 mr-1" /> Enviado
        </Badge>
      )}
      {log.status === "sending" && (
        <Badge variant="outline" className="border-primary/50 text-primary text-xs shrink-0">
          <Loader2 className="h-3 w-3 mr-1 animate-spin" /> Enviando
        </Badge>
      )}
      {log.status === "failed" && (
        <Badge variant="outline" className="border-destructive/50 text-destructive text-xs shrink-0">
          <AlertCircle className="h-3 w-3 mr-1" /> Falha
        </Badge>
      )}
      {log.error && (
        <span className="text-xs text-destructive truncate hidden md:block">{log.error}</span>
      )}
    </div>
  );
}
