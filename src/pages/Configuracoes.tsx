import { useState, useEffect } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { useToast } from "@/hooks/use-toast";
import { Users, Shield, User, Eye, EyeOff, Loader2, UserPlus, Settings, KeyRound } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import * as uazapi from "@/services/uazapi";

interface TeamMember {
  id: string;
  full_name: string | null;
  email: string;
  role: string;
  created_at: string;
}

export default function Configuracoes() {
  const { toast } = useToast();
  const permissions = usePermissions();

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Configurações</h1>

      <Tabs defaultValue="perfil">
        <TabsList className="bg-secondary flex-wrap h-auto gap-1">
          <TabsTrigger value="perfil"><User className="h-4 w-4 mr-1.5" /> Perfil</TabsTrigger>
          {permissions.canManageTeam && (
            <TabsTrigger value="equipe"><Users className="h-4 w-4 mr-1.5" /> Equipe</TabsTrigger>
          )}
          {permissions.canConfigureApi && (
            <TabsTrigger value="api"><Settings className="h-4 w-4 mr-1.5" /> API</TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="perfil">
          <ProfileTab />
        </TabsContent>

        {permissions.canManageTeam && (
          <TabsContent value="equipe">
            <TeamTab />
          </TabsContent>
        )}

        {permissions.canConfigureApi && (
          <TabsContent value="api">
            <ApiTab />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

// ─── PROFILE TAB ──────────────────────────────────────
function ProfileTab() {
  const { toast } = useToast();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        setEmail(user.email || "");
        const { data: profile } = await supabase
          .from("profiles")
          .select("full_name")
          .eq("id", user.id)
          .single();
        if (profile) setFullName(profile.full_name || "");
      }
      setLoading(false);
    }
    load();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      await supabase.from("profiles").update({ full_name: fullName }).eq("id", user.id);

      if (newPassword) {
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (error) throw error;
        setNewPassword("");
      }

      toast({ title: "Perfil atualizado com sucesso" });
    } catch (err: any) {
      toast({ title: "Erro ao salvar", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <Card className="border-border">
      <CardHeader>
        <CardTitle className="text-lg">Meu Perfil</CardTitle>
        <CardDescription>Gerencie suas informações pessoais</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 w-full sm:max-w-md">
        <div className="space-y-2">
          <Label>Nome</Label>
          <Input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Seu nome" className="bg-secondary border-border" />
        </div>
        <div className="space-y-2">
          <Label>Email</Label>
          <Input value={email} disabled className="bg-muted border-border opacity-60" />
        </div>
        <div className="space-y-2">
          <Label>Nova Senha</Label>
          <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Deixe em branco para manter a atual" className="bg-secondary border-border" />
        </div>
        <Button onClick={handleSave} disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          Salvar
        </Button>
      </CardContent>
    </Card>
  );
}

// ─── TEAM TAB ──────────────────────────────────────
function TeamTab() {
  const { toast } = useToast();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("operator");
  const [inviting, setInviting] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);

  useEffect(() => {
    fetchMembers();
  }, []);

  const fetchMembers = async () => {
    setLoading(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setLoading(false); return; }

    const { data: profile } = await supabase
      .from("profiles")
      .select("workspace_id")
      .eq("id", user.id)
      .single();

    if (!profile?.workspace_id) { setLoading(false); return; }

    // Get all profiles in the workspace
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name, created_at")
      .eq("workspace_id", profile.workspace_id);

    if (!profiles) { setLoading(false); return; }

    // Get roles for these users
    const userIds = profiles.map((p) => p.id);
    const { data: roles } = await supabase
      .from("user_roles")
      .select("user_id, role")
      .in("user_id", userIds);

    const roleMap: Record<string, string> = {};
    roles?.forEach((r) => { roleMap[r.user_id] = r.role; });

    // We can't get emails from auth table via client, so we'll use the profile name
    const teamMembers: TeamMember[] = profiles.map((p) => ({
      id: p.id,
      full_name: p.full_name,
      email: "", // emails aren't accessible from client
      role: roleMap[p.id] || "viewer",
      created_at: p.created_at,
    }));

    setMembers(teamMembers);
    setLoading(false);
  };

  const handleInvite = async () => {
    if (!inviteEmail) {
      toast({ title: "Informe o email", variant: "destructive" });
      return;
    }
    setInviting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await supabase.functions.invoke("invite-member", {
        body: { email: inviteEmail, role: inviteRole },
      });

      if (res.error) throw new Error(res.error.message);
      if (res.data?.error) throw new Error(res.data.error);

      toast({ title: "Membro convidado!", description: res.data?.message || "Convite enviado com sucesso." });
      setInviteEmail("");
      setDialogOpen(false);
      fetchMembers();
    } catch (err: any) {
      toast({ title: "Erro ao convidar", description: err.message, variant: "destructive" });
    } finally {
      setInviting(false);
    }
  };

  const roleBadge = (role: string) => {
    const styles: Record<string, string> = {
      admin: "bg-primary/20 text-primary",
      operator: "bg-[hsl(var(--success))]/20 text-[hsl(var(--success))]",
      viewer: "bg-muted text-muted-foreground",
    };
    const labels: Record<string, string> = {
      admin: "Admin",
      operator: "Operador",
      viewer: "Viewer",
    };
    return <Badge className={styles[role] || styles.viewer}>{labels[role] || role}</Badge>;
  };

  if (loading) return <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <Card className="border-border">
      <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <CardTitle className="text-lg">Equipe</CardTitle>
          <CardDescription>{members.length} membro{members.length !== 1 ? "s" : ""} no workspace</CardDescription>
        </div>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button className="w-full sm:w-auto"><UserPlus className="h-4 w-4 mr-2" /> Convidar Membro</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Convidar Membro</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>Email</Label>
                <Input value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="email@exemplo.com" className="bg-secondary border-border" />
              </div>
              <div className="space-y-2">
                <Label>Papel</Label>
                <Select value={inviteRole} onValueChange={setInviteRole}>
                  <SelectTrigger className="bg-secondary border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">Admin — Acesso total</SelectItem>
                    <SelectItem value="operator">Operador — Campanhas e contatos</SelectItem>
                    <SelectItem value="viewer">Viewer — Somente visualização</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="ghost">Cancelar</Button>
              </DialogClose>
              <Button onClick={handleInvite} disabled={inviting}>
                {inviting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Enviar Convite
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent>
        <div className="rounded-lg border border-border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="bg-secondary/50">
                <TableHead>Nome</TableHead>
                <TableHead>Papel</TableHead>
                <TableHead className="hidden sm:table-cell">Data de Entrada</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-medium">{m.full_name || "Sem nome"}</TableCell>
                  <TableCell>{roleBadge(m.role)}</TableCell>
                  <TableCell className="text-muted-foreground hidden sm:table-cell">{format(new Date(m.created_at), "dd/MM/yyyy", { locale: ptBR })}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── API TAB ──────────────────────────────────────
function ApiTab() {
  const { toast } = useToast();
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [instanceId, setInstanceId] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setLoading(false); return; }
      const { data: profile } = await supabase
        .from("profiles")
        .select("workspace_id")
        .eq("id", user.id)
        .single();
      if (!profile?.workspace_id) { setLoading(false); return; }
      setWorkspaceId(profile.workspace_id);

      const { data: ws } = await supabase
        .from("workspaces")
        .select("uazapi_base_url, uazapi_api_key, uazapi_instance_id")
        .eq("id", profile.workspace_id)
        .single();
      if (ws) {
        setBaseUrl(ws.uazapi_base_url || "");
        setApiKey(ws.uazapi_api_key || "");
        setInstanceId(ws.uazapi_instance_id || "");
      }
      setLoading(false);
    }
    load();
  }, []);

  const handleSave = async () => {
    if (!workspaceId) return;
    setSaving(true);
    try {
      await uazapi.saveCredentials(workspaceId, { baseUrl, apiKey, instanceId });
      toast({ title: "Configurações da API salvas com sucesso" });
    } catch (err: any) {
      toast({ title: "Erro ao salvar", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <Card className="border-border">
      <CardHeader>
        <CardTitle className="text-lg">Configurações da API</CardTitle>
        <CardDescription>Configure a conexão com a API de envio de mensagens</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 w-full sm:max-w-md">
        <div className="space-y-2">
          <Label>URL Base da API</Label>
          <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.uazapi.com/v1" className="bg-secondary border-border" />
        </div>
        <div className="space-y-2">
          <Label>API Key</Label>
          <div className="relative">
            <Input type={showApiKey ? "text" : "password"} value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="Sua chave de API" className="bg-secondary border-border pr-10" />
            <button type="button" onClick={() => setShowApiKey(!showApiKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <div className="space-y-2">
          <Label>Instance ID</Label>
          <Input value={instanceId} onChange={(e) => setInstanceId(e.target.value)} placeholder="ID da instância" className="bg-secondary border-border" />
        </div>
        <Button onClick={handleSave} disabled={saving} className="w-full">
          {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          Salvar Configurações
        </Button>
      </CardContent>
    </Card>
  );
}
