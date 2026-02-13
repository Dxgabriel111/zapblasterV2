import { useState, useCallback, useRef } from "react";
import * as XLSX from "xlsx";
import { Upload, FileSpreadsheet, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  Table, TableHeader, TableBody, TableHead, TableRow, TableCell,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

const PHONE_COLUMNS = ["telefone", "phone", "numero", "whatsapp", "celular", "fone", "número", "tel"];

interface ParsedContact {
  phone: string;
  name: string;
  customFields: Record<string, string>;
  valid: boolean;
  error?: string;
}

interface ContactImportProps {
  workspaceId: string | null;
  onImported: () => void;
}

function normalizePhone(raw: string): { phone: string; valid: boolean; error?: string } {
  let cleaned = raw.replace(/[\s\-().+]/g, "");
  if (!cleaned) return { phone: "", valid: false, error: "Vazio" };

  // Remove leading zeros after country code or standalone
  if (cleaned.startsWith("55") && cleaned.length > 12) {
    // already has country code
  } else if (cleaned.length >= 10 && cleaned.length <= 11) {
    cleaned = "55" + cleaned;
  }

  if (cleaned.length < 12 || cleaned.length > 13) {
    return { phone: cleaned, valid: false, error: `Formato inválido (${cleaned.length} dígitos)` };
  }

  return { phone: cleaned, valid: true };
}

function detectPhoneColumn(headers: string[]): string | null {
  const lower = headers.map((h) => h.toLowerCase().trim());
  for (const keyword of PHONE_COLUMNS) {
    const idx = lower.findIndex((h) => h.includes(keyword));
    if (idx >= 0) return headers[idx];
  }
  return null;
}

export default function ContactImport({ workspaceId, onImported }: ContactImportProps) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [parsed, setParsed] = useState<ParsedContact[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [phoneCol, setPhoneCol] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ success: number; errors: number } | null>(null);

  const processFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: "array" });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json<Record<string, string>>(sheet, { defval: "" });

        if (!json.length) {
          toast({ title: "Arquivo vazio", description: "A planilha não contém dados.", variant: "destructive" });
          return;
        }

        const cols = Object.keys(json[0]);
        setHeaders(cols);

        const detected = detectPhoneColumn(cols);
        setPhoneCol(detected);

        if (!detected) {
          toast({
            title: "Coluna de telefone não encontrada",
            description: "Nenhuma coluna com nome telefone, phone, numero, whatsapp, celular ou fone.",
            variant: "destructive",
          });
          return;
        }

        const contacts: ParsedContact[] = json.map((row) => {
          const rawPhone = String(row[detected] || "");
          const { phone, valid, error } = normalizePhone(rawPhone);
          const customFields: Record<string, string> = {};
          cols.forEach((c) => {
            if (c !== detected) {
              const val = String(row[c] || "").trim();
              if (val) customFields[c] = val;
            }
          });
          // Try to find name from common columns
          const nameCol = cols.find((c) => ["nome", "name", "contato", "contact"].includes(c.toLowerCase().trim()));
          return {
            phone,
            name: nameCol ? String(row[nameCol] || "").trim() : "",
            customFields: nameCol
              ? Object.fromEntries(Object.entries(customFields).filter(([k]) => k !== nameCol))
              : customFields,
            valid,
            error,
          };
        });

        setParsed(contacts);
        setShowPreview(true);
        setResult(null);
      } catch {
        toast({ title: "Erro ao ler arquivo", description: "Verifique se o arquivo é uma planilha válida.", variant: "destructive" });
      }
    };
    reader.readAsArrayBuffer(file);
  }, [toast]);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const file = e.dataTransfer.files[0];
      if (file) processFile(file);
    },
    [processFile]
  );

  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) processFile(file);
      e.target.value = "";
    },
    [processFile]
  );

  const handleImport = useCallback(async () => {
    if (!workspaceId) {
      toast({ title: "Erro", description: "Workspace não encontrado. Faça login novamente.", variant: "destructive" });
      return;
    }
    setImporting(true);
    const validContacts = parsed.filter((c) => c.valid);
    let success = 0;
    let errors = 0;

    // Batch insert in chunks of 100
    const chunkSize = 100;
    for (let i = 0; i < validContacts.length; i += chunkSize) {
      const chunk = validContacts.slice(i, i + chunkSize).map((c) => ({
        workspace_id: workspaceId,
        phone: c.phone,
        name: c.name || null,
        custom_fields: c.customFields,
        source: "import" as const,
      }));

      const { error, data } = await supabase.from("contacts").insert(chunk).select("id");
      if (error) {
        errors += chunk.length;
      } else {
        success += data?.length || 0;
      }
    }

    errors += parsed.filter((c) => !c.valid).length;
    setResult({ success, errors });
    setImporting(false);

    if (success > 0) {
      toast({ title: "Importação concluída", description: `${success} contatos importados.` });
      onImported();
    }
  }, [parsed, workspaceId, toast, onImported]);

  const validCount = parsed.filter((c) => c.valid).length;
  const invalidCount = parsed.filter((c) => !c.valid).length;

  return (
    <>
      <div
        className={`relative border-2 border-dashed rounded-xl p-10 text-center transition-colors cursor-pointer ${
          dragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"
        }`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => fileRef.current?.click()}
      >
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={handleFileSelect}
        />
        <div className="flex flex-col items-center gap-3">
          <div className="h-14 w-14 rounded-xl bg-muted flex items-center justify-center">
            <Upload className="h-7 w-7 text-muted-foreground" />
          </div>
          <div>
            <p className="font-medium">Arraste sua planilha aqui ou clique para selecionar</p>
            <p className="text-sm text-muted-foreground mt-1">Formatos aceitos: .xlsx, .xls, .csv</p>
          </div>
        </div>
      </div>

      {/* Preview Modal */}
      <Dialog open={showPreview} onOpenChange={setShowPreview}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5" />
              Preview da Importação
            </DialogTitle>
            <DialogDescription>
              {phoneCol && (
                <span>
                  Coluna de telefone detectada: <strong>{phoneCol}</strong>
                </span>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="flex gap-2">
              <Badge variant="outline" className="border-success/50 text-success">
                <CheckCircle2 className="h-3 w-3 mr-1" />
                {validCount} válidos
              </Badge>
              {invalidCount > 0 && (
                <Badge variant="outline" className="border-destructive/50 text-destructive">
                  <AlertCircle className="h-3 w-3 mr-1" />
                  {invalidCount} com erros
                </Badge>
              )}
            </div>

            <div className="text-xs text-muted-foreground">
              Colunas detectadas: {headers.join(", ")}
            </div>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Telefone</TableHead>
                  <TableHead>Nome</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {parsed.slice(0, 5).map((c, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-mono text-sm">{c.phone || "—"}</TableCell>
                    <TableCell>{c.name || "—"}</TableCell>
                    <TableCell>
                      {c.valid ? (
                        <Badge variant="outline" className="border-success/50 text-success text-xs">OK</Badge>
                      ) : (
                        <Badge variant="outline" className="border-destructive/50 text-destructive text-xs">{c.error}</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {parsed.length > 5 && (
              <p className="text-xs text-muted-foreground text-center">
                ...e mais {parsed.length - 5} contatos
              </p>
            )}

            {result && (
              <div className="bg-muted rounded-lg p-3 text-sm text-center">
                <span className="text-success font-medium">{result.success} importados</span>
                {result.errors > 0 && (
                  <span className="text-destructive font-medium ml-2">{result.errors} com erros</span>
                )}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowPreview(false)}>Cancelar</Button>
            <Button onClick={handleImport} disabled={importing || validCount === 0}>
              {importing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
              Confirmar Importação ({validCount})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
