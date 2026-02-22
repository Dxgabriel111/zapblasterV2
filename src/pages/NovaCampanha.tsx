import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  Image, Type, ImagePlus, Upload, Loader2, Save, Bookmark, Clock, Rocket,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import MessageEditor from "@/components/campaigns/MessageEditor";
import WhatsAppPreview from "@/components/campaigns/WhatsAppPreview";
import ContactSelector from "@/components/campaigns/ContactSelector";

type MsgType = "text" | "image" | "text_and_image";

interface SimpleContact {
  id: string;
  phone: string;
  name: string | null;
}

export default function NovaCampanha() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);

  // Campaign fields
  const [name, setName] = useState("");
  const [messageType, setMessageType] = useState<MsgType>("text");
  const [messageText, setMessageText] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [delayMin, setDelayMin] = useState(8);
  const [delayMax, setDelayMax] = useState(25);

  // Contacts
  const [selectedContacts, setSelectedContacts] = useState<SimpleContact[]>([]);
  const [previewIndex, setPreviewIndex] = useState(0);

  // Template modal
  const [templateModal, setTemplateModal] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateTags, setTemplateTags] = useState("");

  // Schedule modal
  const [scheduleModal, setScheduleModal] = useState(false);
  const [scheduleDateTime, setScheduleDateTime] = useState("");

  // Loading
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      setUserId(user.id);
      const { data } = await supabase
        .from("profiles")
        .select("workspace_id")
        .eq("id", user.id)
        .maybeSingle();
      setWorkspaceId(data?.workspace_id || null);
    }
    load();

    // Check for template prefill from /templates page
    const prefill = sessionStorage.getItem("template_prefill");
    if (prefill) {
      try {
        const data = JSON.parse(prefill);
        if (data.message_text) setMessageText(data.message_text);
        if (data.message_type) setMessageType(data.message_type as MsgType);
        if (data.image_url) setImageUrl(data.image_url);
      } catch {}
      sessionStorage.removeItem("template_prefill");
    }
  }, []);

  const handleImageUpload = useCallback((file: File) => {
    setImageFile(file);
    setImageUrl(URL.createObjectURL(file));
  }, []);

  const handleImageDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      if (file?.type.startsWith("image/")) handleImageUpload(file);
    },
    [handleImageUpload]
  );

  const currentContact = selectedContacts[previewIndex] || null;

  const estimatedTime = useCallback(() => {
    if (selectedContacts.length === 0) return "0 minutos";
    const avgDelay = (delayMin + delayMax) / 2;
    const totalSeconds = selectedContacts.length * avgDelay;
    const minutes = Math.ceil(totalSeconds / 60);
    if (minutes < 60) return `~${minutes} minuto${minutes !== 1 ? "s" : ""}`;
    const hours = Math.floor(minutes / 60);
    const rem = minutes % 60;
    return `~${hours}h${rem > 0 ? ` ${rem}min` : ""}`;
  }, [selectedContacts.length, delayMin, delayMax]);

  const saveCampaign = useCallback(
    async (status: string, scheduledAt?: string) => {
      if (!workspaceId || !name.trim()) {
        toast({ title: "Erro", description: "Preencha o nome da campanha.", variant: "destructive" });
        return null;
      }
      setSaving(true);

      // Upload image to Supabase Storage if a local file was selected
      let finalImageUrl = imageUrl;
      if (imageFile) {
        const ext = imageFile.name.split(".").pop() || "jpg";
        const filePath = `${workspaceId}/${Date.now()}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from("campaign-images")
          .upload(filePath, imageFile, { cacheControl: "3600", upsert: true });

        if (uploadError) {
          toast({ title: "Erro ao fazer upload da imagem", description: uploadError.message, variant: "destructive" });
          setSaving(false);
          return null;
        }

        const { data: urlData } = supabase.storage
          .from("campaign-images")
          .getPublicUrl(filePath);
        finalImageUrl = urlData.publicUrl;
      }

      const { data: campaign, error } = await supabase
        .from("campaigns")
        .insert({
          workspace_id: workspaceId,
          name: name.trim(),
          message_text: messageText,
          image_url: finalImageUrl,
          message_type: messageType,
          status,
          delay_min: delayMin,
          delay_max: delayMax,
          created_by: userId,
          ...(status === "running" ? { started_at: new Date().toISOString() } : {}),
          ...(scheduledAt ? { scheduled_at: scheduledAt } : {}),
        })
        .select("id")
        .single();

      if (error || !campaign) {
        toast({ title: "Erro", description: error?.message || "Falha ao criar campanha.", variant: "destructive" });
        setSaving(false);
        return null;
      }

      // Create dispatches
      if (selectedContacts.length > 0) {
        const chunkSize = 200;
        for (let i = 0; i < selectedContacts.length; i += chunkSize) {
          const chunk = selectedContacts.slice(i, i + chunkSize).map((c) => ({
            campaign_id: campaign.id,
            contact_id: c.id,
            status: "pending" as const,
          }));
          await supabase.from("dispatches").insert(chunk);
        }
      }

      setSaving(false);
      return campaign.id;
    },
    [workspaceId, name, messageText, imageUrl, messageType, delayMin, delayMax, userId, selectedContacts, toast]
  );

  const handleDraft = async () => {
    const id = await saveCampaign("draft");
    if (id) {
      toast({ title: "Rascunho salvo" });
      navigate("/campanhas");
    }
  };

  const handleSchedule = () => {
    // Pre-fill with tomorrow at current time as a sensible default
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setSeconds(0, 0);
    const pad = (n: number) => String(n).padStart(2, "0");
    const defaultVal = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}T${pad(tomorrow.getHours())}:${pad(tomorrow.getMinutes())}`;
    setScheduleDateTime(defaultVal);
    setScheduleModal(true);
  };

  const handleConfirmSchedule = async () => {
    if (!scheduleDateTime) {
      toast({ title: "Erro", description: "Selecione a data e hora do agendamento.", variant: "destructive" });
      return;
    }
    const scheduledAt = new Date(scheduleDateTime).toISOString();
    const id = await saveCampaign("scheduled", scheduledAt);
    if (id) {
      setScheduleModal(false);
      toast({ title: "Campanha agendada", description: `Disparo agendado para ${new Date(scheduleDateTime).toLocaleString("pt-BR")}` });
      navigate("/agendamentos");
    }
  };

  const handleStart = async () => {
    const id = await saveCampaign("running");
    if (id) {
      // Invoke Edge Function to start server-side processing (fire-and-forget)
      supabase.functions
        .invoke("process-campaign", { body: { campaignId: id } })
        .catch(console.error);
      toast({ title: "Campanha iniciada!", description: `${selectedContacts.length} disparos criados.` });
      navigate(`/campanhas/${id}`);
    }
  };

  const handleSaveTemplate = async () => {
    if (!workspaceId || !templateName.trim()) return;
    const { error } = await supabase.from("templates").insert({
      workspace_id: workspaceId,
      name: templateName.trim(),
      message_text: messageText,
      image_url: imageUrl,
      message_type: messageType,
      tags: templateTags ? templateTags.split(",").map((t) => t.trim()).filter(Boolean) : [],
      created_by: userId,
    });
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Template salvo" });
      setTemplateModal(false);
    }
  };

  const MSG_TYPES: { value: MsgType; label: string; icon: typeof Type }[] = [
    { value: "text", label: "Somente Texto", icon: Type },
    { value: "image", label: "Somente Imagem", icon: Image },
    { value: "text_and_image", label: "Texto + Imagem", icon: ImagePlus },
  ];

  const showText = messageType === "text" || messageType === "text_and_image";
  const showImage = messageType === "image" || messageType === "text_and_image";

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Nova Campanha</h1>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        {/* LEFT COLUMN */}
        <div className="xl:col-span-3 space-y-5">
          {/* Campaign Details */}
          <div className="bg-card rounded-xl border p-5 space-y-4">
            <h2 className="font-semibold">Detalhes da Campanha</h2>
            <div className="space-y-2">
              <Label>Nome da campanha *</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Black Friday 2025"
              />
            </div>
            <div className="space-y-2">
              <Label>Tipo de mensagem</Label>
              <div className="flex flex-wrap gap-2">
                {MSG_TYPES.map((t) => (
                  <Button
                    key={t.value}
                    type="button"
                    variant={messageType === t.value ? "default" : "outline"}
                    size="sm"
                    onClick={() => setMessageType(t.value)}
                    className="gap-1.5"
                  >
                    <t.icon className="h-4 w-4" />
                    {t.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          {/* Message */}
          <div className="bg-card rounded-xl border p-5 space-y-4">
            <h2 className="font-semibold">Mensagem</h2>

            {showText && <MessageEditor value={messageText} onChange={setMessageText} />}

            {showImage && (
              <div className="space-y-2">
                <Label>Imagem</Label>
                {imageUrl ? (
                  <div className="relative group">
                    <img src={imageUrl} alt="Upload" className="rounded-lg max-h-48 object-cover w-full" />
                    <button
                      type="button"
                      className="absolute top-2 right-2 bg-background/80 rounded-full p-1.5 opacity-0 group-hover:opacity-100 transition-opacity text-destructive"
                      onClick={() => { setImageUrl(null); setImageFile(null); }}
                    >
                      ✕
                    </button>
                  </div>
                ) : (
                  <div
                    className="border-2 border-dashed rounded-xl p-8 text-center cursor-pointer hover:border-primary/50 transition-colors"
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
                    <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                    <p className="text-sm text-muted-foreground">Arraste uma imagem ou clique para selecionar</p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Delay */}
          <div className="bg-card rounded-xl border p-5 space-y-5">
            <h2 className="font-semibold">Configuração de Delay</h2>
            <div className="space-y-3">
              <div className="flex justify-between text-sm">
                <span>Delay Mínimo</span>
                <span className="font-mono text-primary">{delayMin}s</span>
              </div>
              <Slider
                value={[delayMin]}
                min={5}
                max={delayMax - 15}
                step={1}
                onValueChange={(val) => setDelayMin(Math.min(val[0], delayMax - 15))}
              />
            </div>
            <div className="space-y-3">
              <div className="flex justify-between text-sm">
                <span>Delay Máximo</span>
                <span className="font-mono text-primary">{delayMax}s</span>
              </div>
              <Slider
                value={[delayMax]}
                min={delayMin + 15}
                max={120}
                step={1}
                onValueChange={(val) => setDelayMax(Math.max(val[0], delayMin + 15))}
              />
            </div>
            <p className="text-sm text-muted-foreground">
              O sistema aguardará entre <strong>{delayMin}s</strong> e <strong>{delayMax}s</strong> entre cada envio para evitar banimento.
            </p>
            {selectedContacts.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Tempo estimado para {selectedContacts.length} contatos: <strong>{estimatedTime()}</strong>
              </p>
            )}
          </div>

          {/* Contact Selection */}
          <div className="bg-card rounded-xl border p-5 space-y-4">
            <h2 className="font-semibold">Selecionar Contatos</h2>
            <ContactSelector
              workspaceId={workspaceId}
              selected={selectedContacts}
              onChange={setSelectedContacts}
            />
          </div>
        </div>

        {/* RIGHT COLUMN - Preview */}
        <div className="xl:col-span-2">
          <WhatsAppPreview
            messageText={messageText}
            imageUrl={imageUrl}
            messageType={messageType}
            contactName={currentContact?.name || ""}
            contactPhone={currentContact?.phone || ""}
            previewIndex={previewIndex}
            totalContacts={selectedContacts.length}
            onPrev={() => setPreviewIndex(Math.max(0, previewIndex - 1))}
            onNext={() => setPreviewIndex(Math.min(selectedContacts.length - 1, previewIndex + 1))}
          />
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex flex-col sm:flex-row flex-wrap gap-3 sm:justify-end border-t pt-5">
        <Button variant="secondary" onClick={handleDraft} disabled={saving}>
          <Save className="h-4 w-4 mr-2" />
          Salvar como Rascunho
        </Button>
        <Button variant="outline" onClick={() => setTemplateModal(true)} disabled={saving}>
          <Bookmark className="h-4 w-4 mr-2" />
          Salvar como Template
        </Button>
        <Button
          variant="outline"
          className="border-warning/50 text-warning hover:bg-warning/10"
          onClick={handleSchedule}
          disabled={saving}
        >
          <Clock className="h-4 w-4 mr-2" />
          Agendar Disparo
        </Button>
        <Button size="lg" onClick={handleStart} disabled={saving || !name.trim()}>
          {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Rocket className="h-4 w-4 mr-2" />}
          Iniciar Disparo Agora
        </Button>
      </div>

      {/* Schedule modal */}
      <Dialog open={scheduleModal} onOpenChange={setScheduleModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Agendar Disparo</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              Escolha a data e hora em que a campanha será iniciada automaticamente.
            </p>
            <div className="space-y-2">
              <Label>Data e hora do disparo</Label>
              <Input
                type="datetime-local"
                value={scheduleDateTime}
                min={new Date().toISOString().slice(0, 16)}
                onChange={(e) => setScheduleDateTime(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setScheduleModal(false)}>Cancelar</Button>
            <Button onClick={handleConfirmSchedule} disabled={!scheduleDateTime || saving}>
              {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Clock className="h-4 w-4 mr-2" />}
              Confirmar Agendamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Template modal */}
      <Dialog open={templateModal} onOpenChange={setTemplateModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Salvar como Template</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Nome do template</Label>
              <Input value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="Ex: Boas-vindas" />
            </div>
            <div className="space-y-2">
              <Label>Tags (separadas por vírgula)</Label>
              <Input value={templateTags} onChange={(e) => setTemplateTags(e.target.value)} placeholder="vendas, marketing" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTemplateModal(false)}>Cancelar</Button>
            <Button onClick={handleSaveTemplate} disabled={!templateName.trim()}>Salvar Template</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
