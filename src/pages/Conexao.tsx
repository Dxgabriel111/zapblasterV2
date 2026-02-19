import { useState, useEffect, useCallback, useRef } from "react";
import { QrCode, CheckCircle2, Wifi, WifiOff, Eye, EyeOff, Loader2, RefreshCw, Power } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import * as uazapi from "@/services/uazapi";

type ConnectionState = "disconnected" | "scanning" | "connected";

interface WorkspaceConfig {
  id: string;
  uazapi_base_url: string | null;
  uazapi_api_key: string | null;
  uazapi_instance_id: string | null;
  connection_status: string;
}

export default function Conexao() {
  const { toast } = useToast();
  const [state, setState] = useState<ConnectionState>("disconnected");
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(60);
  const [connectedNumber, setConnectedNumber] = useState("");
  const [lastCheck, setLastCheck] = useState<Date | null>(null);
  const [loading, setLoading] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(true);

  // Config form
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [instanceId, setInstanceId] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Load workspace config
  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setCheckingStatus(false);
        return;
      }

      const { data: profile } = await supabase
        .from("profiles")
        .select("workspace_id")
        .eq("id", user.id)
        .single();

      if (!profile?.workspace_id) {
        setCheckingStatus(false);
        return;
      }

      setWorkspaceId(profile.workspace_id);

      const { data: ws } = await supabase
        .from("workspaces")
        .select("id, uazapi_base_url, uazapi_api_key, uazapi_instance_id, connection_status")
        .eq("id", profile.workspace_id)
        .single();

      if (ws) {
        setBaseUrl(ws.uazapi_base_url || "");
        setApiKey(ws.uazapi_api_key || "");
        setInstanceId(ws.uazapi_instance_id || "");

        if (ws.uazapi_base_url && ws.uazapi_api_key) {
          try {
      const status = await uazapi.getStatus();
            // Uazapi v1 returns { state: "open" } when connected
            if (status?.state === "open" || status?.connected || status?.status === "CONNECTED") {
              setState("connected");
              setConnectedNumber(status.phone || status.number || status?.instance?.owner || "");
              setLastCheck(new Date());
            }
          } catch {
            // API not reachable, stay disconnected
          }
        }
      }
      setCheckingStatus(false);
    }
    load();
  }, []);

  // Countdown timer for QR
  useEffect(() => {
    if (state === "scanning" && countdown > 0) {
      timerRef.current = setInterval(() => {
        setCountdown((prev) => {
          if (prev <= 1) {
            if (timerRef.current) clearInterval(timerRef.current);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      return () => {
        if (timerRef.current) clearInterval(timerRef.current);
      };
    }
  }, [state, countdown]);

  // Poll status while scanning
  useEffect(() => {
    if (state !== "scanning") return;
    const interval = setInterval(async () => {
      try {
        const status = await uazapi.getStatus();
        if (status?.state === "open" || status?.connected || status?.status === "CONNECTED") {
          setState("connected");
          setConnectedNumber(status.phone || status.number || status?.instance?.owner || "");
          setLastCheck(new Date());
          if (workspaceId) {
            await supabase.from("workspaces").update({ connection_status: "connected" }).eq("id", workspaceId);
          }
        }
      } catch {
        // keep polling
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [state, workspaceId]);

  const handleConnect = useCallback(async () => {
    if (!baseUrl || !apiKey) {
      toast({ title: "Configure a API", description: "Preencha a URL Base e a API Key antes de conectar.", variant: "destructive" });
      return;
    }
    if (!instanceId) {
      toast({ title: "Instance ID obrigatório", description: "Preencha o Instance ID nas configurações abaixo. Você encontra esse valor no painel da Uazapi.", variant: "destructive" });
      return;
    }
    setLoading(true);
    try {
      const res = await uazapi.getQRCode();
      // Uazapi v1: response may be { base64: "data:image/png;base64,..." } or { qr: "..." }
      const qr = res?.base64 || res?.qrcode || res?.qr || res?.data?.base64 || res?.data?.qrcode || res?.data?.qr;
      if (qr) {
        setQrCode(qr);
        setState("scanning");
        setCountdown(60);
      } else {
        toast({ title: "Erro", description: "Não foi possível obter o QR Code.", variant: "destructive" });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro desconhecido";
      if (msg === "API_NOT_CONFIGURED") {
        toast({ title: "API não configurada", description: "Salve as configurações da API abaixo primeiro.", variant: "destructive" });
      } else if (msg === "INSTANCE_ID_REQUIRED") {
        toast({ title: "Instance ID obrigatório", description: "Preencha o Instance ID nas configurações abaixo.", variant: "destructive" });
      } else {
        toast({ title: "Erro ao conectar", description: msg, variant: "destructive" });
      }
    } finally {
      setLoading(false);
    }
  }, [baseUrl, apiKey, toast]);

  const handleDisconnect = useCallback(async () => {
    setLoading(true);
    try {
      await uazapi.disconnect();
      setState("disconnected");
      setQrCode(null);
      setConnectedNumber("");
      if (workspaceId) {
        await supabase.from("workspaces").update({ connection_status: "disconnected" }).eq("id", workspaceId);
      }
      toast({ title: "Desconectado", description: "WhatsApp desconectado com sucesso." });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro";
      toast({ title: "Erro", description: msg, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [workspaceId, toast]);

  const handleSaveConfig = useCallback(async () => {
    if (!workspaceId) {
      toast({ title: "Erro", description: "Workspace não encontrado. Faça login novamente.", variant: "destructive" });
      return;
    }
    setSavingConfig(true);
    try {
      await uazapi.saveCredentials(workspaceId, { baseUrl, apiKey, instanceId });
      toast({ title: "Salvo", description: "Configurações da API salvas com sucesso." });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro";
      toast({ title: "Erro ao salvar", description: msg, variant: "destructive" });
    } finally {
      setSavingConfig(false);
    }
  }, [workspaceId, baseUrl, apiKey, instanceId, toast]);

  const formatPhone = (phone: string) => {
    const clean = phone.replace(/\D/g, "");
    if (clean.length === 13) {
      return `+${clean.slice(0, 2)} (${clean.slice(2, 4)}) ${clean.slice(4, 9)}-${clean.slice(9)}`;
    }
    return phone;
  };

  const timeAgo = (date: Date) => {
    const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
    if (seconds < 60) return `há ${seconds} segundos`;
    const minutes = Math.floor(seconds / 60);
    return `há ${minutes} minuto${minutes > 1 ? "s" : ""}`;
  };

  if (checkingStatus) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold">Conexão WhatsApp</h1>

      {/* Main connection card */}
      <div className="bg-card rounded-xl border p-8">
        <div className="flex flex-col items-center text-center space-y-6">
          {/* STATE 1: Disconnected */}
          {state === "disconnected" && (
            <>
              <div className="h-24 w-24 rounded-2xl bg-muted flex items-center justify-center">
                <QrCode className="h-12 w-12 text-muted-foreground" />
              </div>
              <div>
                <p className="text-lg font-medium">Nenhum número conectado</p>
                <p className="text-sm text-muted-foreground mt-1">
                  Conecte seu WhatsApp para começar a enviar mensagens
                </p>
              </div>
              <Button size="lg" onClick={handleConnect} disabled={loading} className="px-8">
                {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Wifi className="h-4 w-4 mr-2" />}
                Conectar WhatsApp
              </Button>
            </>
          )}

          {/* STATE 2: Scanning QR */}
          {state === "scanning" && (
            <>
              {qrCode && countdown > 0 ? (
                <div className="p-4 bg-white rounded-xl">
                  <img src={qrCode} alt="QR Code" className="h-64 w-64" />
                </div>
              ) : (
                <div className="h-72 w-72 rounded-xl bg-muted flex items-center justify-center">
                  <p className="text-muted-foreground">QR Code expirado</p>
                </div>
              )}
              <div>
                <p className="text-lg font-medium">Escaneie o QR Code com seu WhatsApp</p>
                <p className="text-sm text-muted-foreground mt-1">
                  Abra o WhatsApp → Menu → Aparelhos conectados → Conectar
                </p>
              </div>
              {countdown > 0 ? (
                <div className="flex items-center gap-3">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  <span className="text-sm text-muted-foreground">
                    Aguardando... <span className="font-mono text-foreground">{countdown}s</span>
                  </span>
                </div>
              ) : (
                <Button onClick={handleConnect} disabled={loading}>
                  <RefreshCw className="h-4 w-4 mr-2" />
                  Gerar novo QR Code
                </Button>
              )}
            </>
          )}

          {/* STATE 3: Connected */}
          {state === "connected" && (
            <>
              <div className="h-24 w-24 rounded-2xl bg-success/10 flex items-center justify-center">
                <CheckCircle2 className="h-12 w-12 text-success" />
              </div>
              <div>
                <p className="text-lg font-medium">WhatsApp Conectado</p>
                {connectedNumber && (
                  <p className="text-2xl font-bold mt-2">{formatPhone(connectedNumber)}</p>
                )}
              </div>
              <Badge variant="outline" className="border-success/50 text-success bg-success/10 px-3 py-1">
                <Wifi className="h-3 w-3 mr-1.5" />
                Online
              </Badge>
              {lastCheck && (
                <p className="text-xs text-muted-foreground">
                  Última verificação: {timeAgo(lastCheck)}
                </p>
              )}
              <Button variant="destructive" onClick={handleDisconnect} disabled={loading}>
                {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Power className="h-4 w-4 mr-2" />}
                Desconectar
              </Button>
            </>
          )}
        </div>
      </div>

      {/* API Config card */}
      <div className="bg-card rounded-xl border p-6 space-y-5">
        <h2 className="text-lg font-semibold">Configurações da API Uazapi</h2>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="base-url">URL Base da API</Label>
            <Input
              id="base-url"
              placeholder="free.uazapi.com"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Ex: <span className="font-mono">free.uazapi.com</span> ou <span className="font-mono">https://seu-servidor.uazapi.com</span>
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="api-key">API Key</Label>
            <div className="relative">
              <Input
                id="api-key"
                type={showApiKey ? "text" : "password"}
                placeholder="Sua chave de API"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowApiKey(!showApiKey)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
              >
                {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="instance-id">Instance ID (Token da Instância)</Label>
            <Input
              id="instance-id"
              placeholder="Ex: YYlfFR"
              value={instanceId}
              onChange={(e) => setInstanceId(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Encontre em <span className="font-mono">free.uazapi.com</span> → sua instância → Token
            </p>
          </div>
          <Button onClick={handleSaveConfig} disabled={savingConfig} className="w-full">
            {savingConfig ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
            Salvar Configurações
          </Button>
        </div>
      </div>
    </div>
  );
}
