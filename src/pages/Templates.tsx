import { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Search, FileText, Type, Image, ImagePlus, Copy, Trash2, Pencil, Rocket, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import MessageEditor from "@/components/campaigns/MessageEditor";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

type MsgType = "text" | "image" | "text_and_image";

interface Template {
  id: string;
  name: string;
  message_text: string | null;
  message_type: string | null;
  image_url: string | null;
  tags: string[] | null;
  created_by: string | null;
  created_at: string;
  creator_name?: string;
}

const TAG_COLORS = [
  "bg-primary/20 text-primary",
  "bg-[hsl(var(--success))]/20 text-[hsl(var(--success))]",
  "bg-[hsl(var(--warning))]/20 text-[hsl(var(--warning))]",
  "bg-purple-500/20 text-purple-400",
  "bg-pink-500/20 text-pink-400",
  "bg-cyan-500/20 text-cyan-400",
];

function getTagColor(tag: string) {
  let hash = 0;
  for (let i = 0; i < tag.length; i++) hash = tag.charCodeAt(i) + ((hash << 5) - hash);
  return TAG_COLORS[Math.abs(hash) % TAG_COLORS.length];
}

function renderWhatsAppFormatting(text: string): string {
  return text
    .replace(/\*(.*?)\*/g, "<strong>$1</strong>")
    .replace(/_(.*?)_/g, "<em>$1</em>")
    .replace(/~(.*?)~/g, "<del>$1</del>")
    .replace(/```(.*?)```/gs, "<code>$1</code>")
    .replace(/\n/g, "<br/>");
}

function typeBadge(type: string | null) {
  switch (type) {
    case "image": return <Badge className="bg-purple-500/20 text-purple-400"><Image className="h-3 w-3 mr-1" /> Imagem</Badge>;
    case "text_and_image": return <Badge className="bg-[hsl(var(--warning))]/20 text-[hsl(var(--warning))]"><ImagePlus className="h-3 w-3 mr-1" /> Texto + Imagem</Badge>;
    default: return <Badge className="bg-primary/20 text-primary"><Type className="h-3 w-3 mr-1" /> Texto</Badge>;
  }
}

export default function Templates() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState("");
  const [formTags, setFormTags] = useState("");
  const [formMessageType, setFormMessageType] = useState<MsgType>("text");
  const [formMessageText, setFormMessageText] = useState("");
  const [formImageUrl, setFormImageUrl] = useState<string | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);

  // Delete state
  const [deleteId, setDeleteId] = useState<string | null>(null);

  useEffect(() => {
    loadInit();
  }, []);

  const loadInit = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setLoading(false); return; }
    setUserId(user.id);
    const { data: profile } = await supabase
      .from("profiles")
      .select("workspace_id")
      .eq("id", user.id)
      .single();
    if (profile?.workspace_id) {
      setWorkspaceId(profile.workspace_id);
      await fetchTemplates(profile.workspace_id);
    }
    setLoading(false);
  };

  const fetchTemplates = async (wsId?: string) => {
    const wid = wsId || workspaceId;
    if (!wid) return;
    const { data } = await supabase
      .from("templates")
      .select("id, name, message_text, message_type, image_url, tags, created_by, created_at")
      .eq("workspace_id", wid)
      .order("created_at", { ascending: false });

    if (data) {
      // Fetch creator names
      const creatorIds = [...new Set(data.filter((t) => t.created_by).map((t) => t.created_by!))];
      let nameMap: Record<string, string> = {};
      if (creatorIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, full_name")
          .in("id", creatorIds);
        if (profiles) profiles.forEach((p) => { nameMap[p.id] = p.full_name || "Usuário"; });
      }

      setTemplates(
        data.map((t) => ({
          ...t,
          creator_name: t.created_by ? nameMap[t.created_by] || "Usuário" : undefined,
        }))
      );
    }
  };

  const filtered = useMemo(() => {
    if (!search.trim()) return templates;
    const s = search.toLowerCase();
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(s) ||
        t.tags?.some((tag) => tag.toLowerCase().includes(s))
    );
  }, [templates, search]);

  const openNewModal = () => {
    setEditingId(null);
    setFormName("");
    setFormTags("");
    setFormMessageType("text");
    setFormMessageText("");
    setFormImageUrl(null);
    setModalOpen(true);
  };

  const openEditModal = (t: Template) => {
    setEditingId(t.id);
    setFormName(t.name);
    setFormTags(t.tags?.join(", ") || "");
    setFormMessageType((t.message_type as MsgType) || "text");
    setFormMessageText(t.message_text || "");
    setFormImageUrl(t.image_url);
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!workspaceId || !formName.trim()) {
      toast({ title: "Preencha o nome do template", variant: "destructive" });
      return;
    }
    setSavingTemplate(true);

    const payload = {
      name: formName.trim(),
      message_text: formMessageText,
      message_type: formMessageType,
      image_url: formImageUrl,
      tags: formTags ? formTags.split(",").map((t) => t.trim()).filter(Boolean) : [],
    };

    if (editingId) {
      const { error } = await supabase.from("templates").update(payload).eq("id", editingId);
      if (error) {
        toast({ title: "Erro", description: error.message, variant: "destructive" });
      } else {
        toast({ title: "Template atualizado" });
      }
    } else {
      const { error } = await supabase.from("templates").insert({
        ...payload,
        workspace_id: workspaceId,
        created_by: userId,
      });
      if (error) {
        toast({ title: "Erro", description: error.message, variant: "destructive" });
      } else {
        toast({ title: "Template criado" });
      }
    }

    setSavingTemplate(false);
    setModalOpen(false);
    fetchTemplates();
  };

  const handleDuplicate = async (t: Template) => {
    if (!workspaceId) return;
    const { error } = await supabase.from("templates").insert({
      workspace_id: workspaceId,
      name: `${t.name} (cópia)`,
      message_text: t.message_text,
      message_type: t.message_type,
      image_url: t.image_url,
      tags: t.tags,
      created_by: userId,
    });
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Template duplicado" });
      fetchTemplates();
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    const { error } = await supabase.from("templates").delete().eq("id", deleteId);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Template excluído" });
      fetchTemplates();
    }
    setDeleteId(null);
  };

  const handleUseInCampaign = (t: Template) => {
    // Store template data in sessionStorage for NovaCampanha to pick up
    sessionStorage.setItem(
      "template_prefill",
      JSON.stringify({
        message_text: t.message_text,
        message_type: t.message_type,
        image_url: t.image_url,
      })
    );
    navigate("/campanhas/nova");
  };

  const handleImageUpload = useCallback((file: File) => {
    setFormImageUrl(URL.createObjectURL(file));
  }, []);

  const handleImageDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      if (file?.type.startsWith("image/")) handleImageUpload(file);
    },
    [handleImageUpload]
  );

  const showText = formMessageType === "text" || formMessageType === "text_and_image";
  const showImage = formMessageType === "image" || formMessageType === "text_and_image";

  const MSG_TYPES: { value: MsgType; label: string; icon: typeof Type }[] = [
    { value: "text", label: "Texto", icon: Type },
    { value: "image", label: "Imagem", icon: Image },
    { value: "text_and_image", label: "Texto + Imagem", icon: ImagePlus },
  ];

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
          <h1 className="text-2xl font-bold text-foreground">Templates</h1>
          <p className="text-muted-foreground text-sm mt-1">Mensagens reutilizáveis para suas campanhas</p>
        </div>
        <Button onClick={openNewModal} size="lg">
          <Plus className="h-4 w-4 mr-2" /> Novo Template
        </Button>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nome ou tag..."
          className="pl-9 bg-secondary border-border"
        />
      </div>

      {/* Grid */}
      {filtered.length === 0 ? (
        <Card className="border-border">
          <CardContent className="py-16 text-center">
            <FileText className="h-14 w-14 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-medium text-foreground mb-1">
              {templates.length === 0 ? "Nenhum template criado" : "Nenhum resultado encontrado"}
            </h3>
            <p className="text-muted-foreground text-sm">
              {templates.length === 0
                ? "Crie seu primeiro template para agilizar suas campanhas!"
                : "Tente buscar com outros termos."}
            </p>
            {templates.length === 0 && (
              <Button onClick={openNewModal} className="mt-4">
                <Plus className="h-4 w-4 mr-2" /> Criar Template
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((t) => (
            <Card key={t.id} className="border-border hover:border-primary/30 transition-colors flex flex-col">
              <CardContent className="pt-5 pb-4 flex flex-col flex-1">
                {/* Image thumbnail */}
                {t.image_url && (
                  <div className="rounded-lg overflow-hidden mb-3 h-36 bg-muted">
                    <img src={t.image_url} alt="" className="w-full h-full object-cover" />
                  </div>
                )}

                {/* Name + type */}
                <div className="flex items-start justify-between gap-2 mb-2">
                  <h3 className="font-semibold text-foreground text-base leading-tight">{t.name}</h3>
                  {typeBadge(t.message_type)}
                </div>

                {/* Text preview */}
                {t.message_text && (
                  <p className="text-sm text-muted-foreground mb-3 line-clamp-3">
                    {t.message_text.length > 100
                      ? t.message_text.slice(0, 100) + "..."
                      : t.message_text}
                  </p>
                )}

                {/* Tags */}
                {t.tags && t.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {t.tags.map((tag) => (
                      <Badge key={tag} variant="outline" className={`text-xs ${getTagColor(tag)}`}>
                        {tag}
                      </Badge>
                    ))}
                  </div>
                )}

                {/* Spacer */}
                <div className="flex-1" />

                {/* Footer */}
                <p className="text-xs text-muted-foreground mb-3">
                  {t.creator_name ? `Criado por ${t.creator_name}` : "Criado"} em{" "}
                  {format(new Date(t.created_at), "dd/MM/yyyy", { locale: ptBR })}
                </p>

                {/* Actions */}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => handleUseInCampaign(t)}>
                    <Rocket className="h-3.5 w-3.5 mr-1" /> Usar em Campanha
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => openEditModal(t)}>
                    <Pencil className="h-3.5 w-3.5 mr-1" /> Editar
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => handleDuplicate(t)}>
                    <Copy className="h-3.5 w-3.5 mr-1" /> Duplicar
                  </Button>
                  <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10" onClick={() => setDeleteId(t.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create/Edit Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? "Editar Template" : "Novo Template"}</DialogTitle>
          </DialogHeader>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Form */}
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Nome do template *</Label>
                <Input value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="Ex: Boas-vindas" className="bg-secondary border-border" />
              </div>

              <div className="space-y-2">
                <Label>Tags (separadas por vírgula)</Label>
                <Input value={formTags} onChange={(e) => setFormTags(e.target.value)} placeholder="vendas, marketing, promo" className="bg-secondary border-border" />
                {formTags && (
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {formTags.split(",").map((t) => t.trim()).filter(Boolean).map((tag) => (
                      <Badge key={tag} variant="outline" className={`text-xs ${getTagColor(tag)}`}>{tag}</Badge>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label>Tipo de mensagem</Label>
                <div className="flex gap-2">
                  {MSG_TYPES.map((mt) => (
                    <Button
                      key={mt.value}
                      type="button"
                      variant={formMessageType === mt.value ? "default" : "outline"}
                      size="sm"
                      onClick={() => setFormMessageType(mt.value)}
                      className="gap-1.5"
                    >
                      <mt.icon className="h-4 w-4" />
                      {mt.label}
                    </Button>
                  ))}
                </div>
              </div>

              {showText && (
                <div className="space-y-2">
                  <Label>Mensagem</Label>
                  <MessageEditor value={formMessageText} onChange={setFormMessageText} />
                </div>
              )}

              {showImage && (
                <div className="space-y-2">
                  <Label>Imagem</Label>
                  {formImageUrl ? (
                    <div className="relative group">
                      <img src={formImageUrl} alt="" className="rounded-lg max-h-40 object-cover w-full" />
                      <button
                        type="button"
                        className="absolute top-2 right-2 bg-background/80 rounded-full p-1.5 opacity-0 group-hover:opacity-100 transition-opacity text-destructive"
                        onClick={() => setFormImageUrl(null)}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <div
                      className="border-2 border-dashed rounded-xl p-6 text-center cursor-pointer hover:border-primary/50 transition-colors"
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={handleImageDrop}
                      onClick={() => {
                        const input = document.createElement("input");
                        input.type = "file";
                        input.accept = "image/*";
                        input.onchange = (e) => {
                          const file = (e.target as HTMLInputElement).files?.[0];
                          if (file) handleImageUpload(file);
                        };
                        input.click();
                      }}
                    >
                      <Upload className="h-6 w-6 mx-auto text-muted-foreground mb-1" />
                      <p className="text-xs text-muted-foreground">Arraste ou clique</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Preview */}
            <div>
              <Label className="mb-2 block">Preview</Label>
              <div className="rounded-xl overflow-hidden" style={{ background: "#0B141A" }}>
                <div className="px-4 py-3 flex items-center gap-3" style={{ background: "#1F2C34" }}>
                  <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground">C</div>
                  <span className="text-sm font-medium text-white">Contato</span>
                </div>
                <div className="p-4 min-h-[200px] flex flex-col justify-end">
                  <div className="max-w-[85%] ml-auto">
                    <div className="rounded-lg overflow-hidden" style={{ background: "#005C4B" }}>
                      {showImage && formImageUrl && (
                        <img src={formImageUrl} alt="" className="w-full max-h-36 object-cover" />
                      )}
                      {showImage && !formImageUrl && (
                        <div className="w-full h-24 flex items-center justify-center" style={{ background: "#003D33" }}>
                          <span className="text-xs text-white/50">Imagem</span>
                        </div>
                      )}
                      {showText && formMessageText && (
                        <div className="px-3 py-2">
                          <p
                            className="text-sm text-white leading-relaxed break-words"
                            dangerouslySetInnerHTML={{ __html: renderWhatsAppFormatting(formMessageText) }}
                          />
                        </div>
                      )}
                      {!formMessageText && showText && (
                        <div className="px-3 py-2">
                          <p className="text-sm text-white/40">Digite sua mensagem...</p>
                        </div>
                      )}
                      <div className="px-3 pb-1.5 text-right">
                        <span className="text-[10px]" style={{ color: "rgba(255,255,255,0.45)" }}>12:00</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">Cancelar</Button>
            </DialogClose>
            <Button onClick={handleSave} disabled={savingTemplate || !formName.trim()}>
              {savingTemplate ? <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent mr-2" /> : null}
              Salvar Template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir template?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. O template será removido permanentemente.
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
