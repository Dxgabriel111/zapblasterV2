interface WhatsAppPreviewProps {
  messageText: string;
  imageUrl: string | null;
  messageType: string;
  contactName: string;
  contactPhone: string;
  previewIndex: number;
  totalContacts: number;
  onPrev: () => void;
  onNext: () => void;
}

function renderWhatsAppFormatting(text: string): string {
  return text
    .replace(/\*(.*?)\*/g, "<strong>$1</strong>")
    .replace(/_(.*?)_/g, "<em>$1</em>")
    .replace(/~(.*?)~/g, "<del>$1</del>")
    .replace(/```(.*?)```/gs, "<code>$1</code>")
    .replace(/\n/g, "<br/>");
}

export default function WhatsAppPreview({
  messageText, imageUrl, messageType, contactName, contactPhone,
  previewIndex, totalContacts, onPrev, onNext,
}: WhatsAppPreviewProps) {
  const displayText = messageText
    .replace(/\{nome\}/g, contactName || "Contato")
    .replace(/\{phone\}/g, contactPhone || "5500000000000")
    .replace(/\{empresa\}/g, "Empresa")
    .replace(/\{cidade\}/g, "Cidade");

  const showImage = messageType === "image" || messageType === "text_and_image";
  const showText = messageType === "text" || messageType === "text_and_image";

  return (
    <div className="bg-card rounded-xl border p-5 sticky top-6">
      <h3 className="font-semibold mb-4">Preview da Mensagem</h3>

      {/* WhatsApp mockup */}
      <div className="rounded-xl overflow-hidden" style={{ background: "#0B141A" }}>
        {/* Header */}
        <div className="px-4 py-3 flex items-center gap-3" style={{ background: "#1F2C34" }}>
          <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground">
            {(contactName || "C")[0].toUpperCase()}
          </div>
          <span className="text-sm font-medium text-white truncate">{contactName || "Contato"}</span>
        </div>

        {/* Messages area */}
        <div className="p-4 min-h-[280px] flex flex-col justify-end">
          <div className="max-w-[85%] ml-auto">
            <div className="rounded-lg overflow-hidden" style={{ background: "#005C4B" }}>
              {showImage && imageUrl && (
                <img src={imageUrl} alt="Preview" className="w-full max-h-48 object-cover" />
              )}
              {showImage && !imageUrl && (
                <div className="w-full h-32 flex items-center justify-center" style={{ background: "#003D33" }}>
                  <span className="text-xs text-white/50">Imagem não selecionada</span>
                </div>
              )}
              {showText && displayText && (
                <div className="px-3 py-2">
                  <p
                    className="text-sm text-white leading-relaxed break-words"
                    dangerouslySetInnerHTML={{ __html: renderWhatsAppFormatting(displayText) }}
                  />
                </div>
              )}
              <div className="px-3 pb-1.5 text-right">
                <span className="text-[10px]" style={{ color: "rgba(255,255,255,0.45)" }}>12:00</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation */}
      {totalContacts > 0 && (
        <div className="mt-4 flex items-center justify-between">
          <button
            onClick={onPrev}
            disabled={previewIndex <= 0}
            className="text-sm text-primary disabled:text-muted-foreground transition-colors"
          >
            ← Anterior
          </button>
          <p className="text-xs text-muted-foreground text-center">
            Visualizando para: {contactName || "Contato"} ({contactPhone})
          </p>
          <button
            onClick={onNext}
            disabled={previewIndex >= totalContacts - 1}
            className="text-sm text-primary disabled:text-muted-foreground transition-colors"
          >
            Próximo →
          </button>
        </div>
      )}

      {totalContacts === 0 && (
        <p className="text-xs text-muted-foreground text-center mt-3">
          Selecione contatos para visualizar o preview
        </p>
      )}
    </div>
  );
}
