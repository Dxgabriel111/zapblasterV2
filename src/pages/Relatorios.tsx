import { useState, useEffect, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { FileText, BarChart3, AlertTriangle, Download, FileSpreadsheet, ArrowLeft, Calendar } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

type ReportType = "campaign" | "consolidated" | "failures" | null;

interface Campaign {
  id: string;
  name: string;
  status: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

interface Dispatch {
  id: string;
  status: string;
  error_message: string | null;
  attempts: number | null;
  sent_at: string | null;
  campaign_id: string;
  contact_id: string;
}

interface Contact {
  id: string;
  name: string | null;
  phone: string;
}

export default function Relatorios() {
  const { toast } = useToast();
  const [reportType, setReportType] = useState<ReportType>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState("");
  const [dispatches, setDispatches] = useState<Dispatch[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchCampaigns();
  }, []);

  const fetchCampaigns = async () => {
    const { data } = await supabase
      .from("campaigns")
      .select("id, name, status, created_at, started_at, completed_at")
      .order("created_at", { ascending: false });
    if (data) setCampaigns(data);
  };

  const fetchCampaignReport = async (campaignId: string) => {
    setLoading(true);
    const { data: dispData } = await supabase
      .from("dispatches")
      .select("id, status, error_message, attempts, sent_at, campaign_id, contact_id")
      .eq("campaign_id", campaignId);
    if (dispData) {
      setDispatches(dispData);
      const contactIds = [...new Set(dispData.map((d) => d.contact_id))];
      if (contactIds.length > 0) {
        const { data: cData } = await supabase
          .from("contacts")
          .select("id, name, phone")
          .in("id", contactIds);
        if (cData) setContacts(cData);
      }
    }
    setLoading(false);
  };

  const fetchConsolidated = async () => {
    if (!dateFrom || !dateTo) {
      toast({ title: "Selecione o período", variant: "destructive" });
      return;
    }
    setLoading(true);
    const { data: dispData } = await supabase
      .from("dispatches")
      .select("id, status, error_message, attempts, sent_at, campaign_id, contact_id")
      .gte("sent_at", new Date(dateFrom).toISOString())
      .lte("sent_at", new Date(dateTo + "T23:59:59").toISOString());
    if (dispData) setDispatches(dispData);
    setLoading(false);
  };

  const fetchFailures = async () => {
    if (!dateFrom || !dateTo) {
      toast({ title: "Selecione o período", variant: "destructive" });
      return;
    }
    setLoading(true);
    const { data: dispData } = await supabase
      .from("dispatches")
      .select("id, status, error_message, attempts, sent_at, campaign_id, contact_id")
      .eq("status", "failed")
      .gte("sent_at", new Date(dateFrom).toISOString())
      .lte("sent_at", new Date(dateTo + "T23:59:59").toISOString());
    if (dispData) {
      setDispatches(dispData);
      const contactIds = [...new Set(dispData.map((d) => d.contact_id))];
      if (contactIds.length > 0) {
        const { data: cData } = await supabase
          .from("contacts")
          .select("id, name, phone")
          .in("id", contactIds);
        if (cData) setContacts(cData);
      }
    }
    setLoading(false);
  };

  const selectedCampaign = campaigns.find((c) => c.id === selectedCampaignId);

  const campaignStats = useMemo(() => {
    const total = dispatches.length;
    const sent = dispatches.filter((d) => d.status !== "pending").length;
    const delivered = dispatches.filter((d) => ["delivered", "read"].includes(d.status)).length;
    const read = dispatches.filter((d) => d.status === "read").length;
    const failed = dispatches.filter((d) => d.status === "failed").length;
    return { total, sent, delivered, read, failed };
  }, [dispatches]);

  const consolidatedRows = useMemo(() => {
    const map: Record<string, { sent: number; delivered: number; read: number; failed: number; total: number }> = {};
    dispatches.forEach((d) => {
      if (!map[d.campaign_id]) map[d.campaign_id] = { sent: 0, delivered: 0, read: 0, failed: 0, total: 0 };
      map[d.campaign_id].total++;
      if (d.status !== "pending") map[d.campaign_id].sent++;
      if (["delivered", "read"].includes(d.status)) map[d.campaign_id].delivered++;
      if (d.status === "read") map[d.campaign_id].read++;
      if (d.status === "failed") map[d.campaign_id].failed++;
    });
    return Object.entries(map).map(([cid, stats]) => {
      const camp = campaigns.find((c) => c.id === cid);
      return { id: cid, name: camp?.name || "—", date: camp?.created_at || "", ...stats };
    });
  }, [dispatches, campaigns]);

  const failureGroups = useMemo(() => {
    const map: Record<string, number> = {};
    dispatches.forEach((d) => {
      const reason = d.error_message || "Erro desconhecido";
      map[reason] = (map[reason] || 0) + 1;
    });
    return Object.entries(map)
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count);
  }, [dispatches]);

  const contactMap = useMemo(() => {
    const m: Record<string, Contact> = {};
    contacts.forEach((c) => (m[c.id] = c));
    return m;
  }, [contacts]);

  // Export helpers
  const downloadCsv = (headers: string[], rows: string[][], filename: string) => {
    const csvContent = [headers.join(","), ...rows.map((r) => r.map((c) => `"${(c || "").replace(/"/g, '""')}"`).join(","))].join("\n");
    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadPdf = async (title: string, headers: string[], rows: string[][], filename: string) => {
    const { default: jsPDF } = await import("jspdf");
    await import("jspdf-autotable");
    const doc = new jsPDF({ orientation: rows[0]?.length > 5 ? "landscape" : "portrait" }) as any;
    doc.setFontSize(18);
    doc.setTextColor(59, 130, 246);
    doc.text("ZapBlast", 14, 18);
    doc.setFontSize(10);
    doc.setTextColor(120, 120, 120);
    doc.text(`Gerado em ${format(new Date(), "dd/MM/yyyy HH:mm", { locale: ptBR })}`, 14, 25);
    doc.setFontSize(14);
    doc.setTextColor(30, 30, 30);
    doc.text(title, 14, 35);
    doc.autoTable({
      startY: 42,
      head: [headers],
      body: rows,
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [59, 130, 246], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [245, 247, 250] },
    });
    doc.save(filename);
  };

  const exportCampaignCsv = () => {
    const headers = ["Contato", "Telefone", "Status", "Enviado em", "Erro"];
    const rows = dispatches.map((d) => {
      const c = contactMap[d.contact_id];
      return [c?.name || "—", c?.phone || "—", d.status, d.sent_at ? format(new Date(d.sent_at), "dd/MM/yyyy HH:mm") : "—", d.error_message || ""];
    });
    downloadCsv(headers, rows, `relatorio-campanha-${selectedCampaign?.name || "export"}.csv`);
  };

  const exportCampaignPdf = () => {
    const headers = ["Contato", "Telefone", "Status", "Enviado em", "Erro"];
    const rows = dispatches.map((d) => {
      const c = contactMap[d.contact_id];
      return [c?.name || "—", c?.phone || "—", d.status, d.sent_at ? format(new Date(d.sent_at), "dd/MM/yyyy HH:mm") : "—", d.error_message || ""];
    });
    downloadPdf(`Relatório: ${selectedCampaign?.name || "Campanha"}`, headers, rows, `relatorio-campanha.pdf`);
  };

  const exportConsolidatedCsv = () => {
    const headers = ["Campanha", "Data", "Total", "Enviados", "Entregues", "Lidos", "Falhas"];
    const rows = consolidatedRows.map((r) => [r.name, r.date ? format(new Date(r.date), "dd/MM/yyyy") : "—", String(r.total), String(r.sent), String(r.delivered), String(r.read), String(r.failed)]);
    const totals = consolidatedRows.reduce((acc, r) => ({ total: acc.total + r.total, sent: acc.sent + r.sent, delivered: acc.delivered + r.delivered, read: acc.read + r.read, failed: acc.failed + r.failed }), { total: 0, sent: 0, delivered: 0, read: 0, failed: 0 });
    rows.push(["TOTAL", "", String(totals.total), String(totals.sent), String(totals.delivered), String(totals.read), String(totals.failed)]);
    downloadCsv(headers, rows, "relatorio-consolidado.csv");
  };

  const exportConsolidatedPdf = () => {
    const headers = ["Campanha", "Data", "Total", "Enviados", "Entregues", "Lidos", "Falhas"];
    const rows = consolidatedRows.map((r) => [r.name, r.date ? format(new Date(r.date), "dd/MM/yyyy") : "—", String(r.total), String(r.sent), String(r.delivered), String(r.read), String(r.failed)]);
    downloadPdf("Relatório Consolidado", headers, rows, "relatorio-consolidado.pdf");
  };

  const exportFailuresCsv = () => {
    const headers = ["Campanha", "Número", "Motivo", "Tentativas", "Data"];
    const rows = dispatches.map((d) => {
      const c = contactMap[d.contact_id];
      const camp = campaigns.find((ca) => ca.id === d.campaign_id);
      return [camp?.name || "—", c?.phone || "—", d.error_message || "Desconhecido", String(d.attempts || 0), d.sent_at ? format(new Date(d.sent_at), "dd/MM/yyyy HH:mm") : "—"];
    });
    downloadCsv(headers, rows, "relatorio-falhas.csv");
  };

  const exportFailuresPdf = () => {
    const headers = ["Campanha", "Número", "Motivo", "Tentativas", "Data"];
    const rows = dispatches.map((d) => {
      const c = contactMap[d.contact_id];
      const camp = campaigns.find((ca) => ca.id === d.campaign_id);
      return [camp?.name || "—", c?.phone || "—", d.error_message || "Desconhecido", String(d.attempts || 0), d.sent_at ? format(new Date(d.sent_at), "dd/MM/yyyy HH:mm") : "—"];
    });
    downloadPdf("Relatório de Falhas", headers, rows, "relatorio-falhas.pdf");
  };

  const statusBadge = (status: string) => {
    const map: Record<string, string> = {
      pending: "bg-muted text-muted-foreground",
      sent: "bg-primary/20 text-primary",
      delivered: "bg-[hsl(var(--success))]/20 text-[hsl(var(--success))]",
      read: "bg-emerald-900/40 text-emerald-300",
      failed: "bg-destructive/20 text-destructive",
    };
    return <Badge className={map[status] || "bg-muted text-muted-foreground"}>{status}</Badge>;
  };

  // --- VIEWS ---

  if (!reportType) {
    return (
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Relatórios</h1>
          <p className="text-muted-foreground mt-1">Gere e exporte relatórios detalhados dos seus disparos</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Card
            className="cursor-pointer border-border hover:border-primary/50 transition-colors group"
            onClick={() => setReportType("campaign")}
          >
            <CardContent className="flex flex-col items-center justify-center py-10 text-center gap-4">
              <div className="p-4 rounded-xl bg-primary/10 group-hover:bg-primary/20 transition-colors">
                <FileText className="h-8 w-8 text-primary" />
              </div>
              <div>
                <h3 className="font-semibold text-foreground text-lg">Relatório por Campanha</h3>
                <p className="text-sm text-muted-foreground mt-1">Selecione uma campanha e veja todos os detalhes</p>
              </div>
            </CardContent>
          </Card>
          <Card
            className="cursor-pointer border-border hover:border-primary/50 transition-colors group"
            onClick={() => setReportType("consolidated")}
          >
            <CardContent className="flex flex-col items-center justify-center py-10 text-center gap-4">
              <div className="p-4 rounded-xl bg-primary/10 group-hover:bg-primary/20 transition-colors">
                <BarChart3 className="h-8 w-8 text-primary" />
              </div>
              <div>
                <h3 className="font-semibold text-foreground text-lg">Relatório Consolidado</h3>
                <p className="text-sm text-muted-foreground mt-1">Visão geral de todas as campanhas em um período</p>
              </div>
            </CardContent>
          </Card>
          <Card
            className="cursor-pointer border-border hover:border-primary/50 transition-colors group"
            onClick={() => setReportType("failures")}
          >
            <CardContent className="flex flex-col items-center justify-center py-10 text-center gap-4">
              <div className="p-4 rounded-xl bg-destructive/10 group-hover:bg-destructive/20 transition-colors">
                <AlertTriangle className="h-8 w-8 text-destructive" />
              </div>
              <div>
                <h3 className="font-semibold text-foreground text-lg">Relatório de Falhas</h3>
                <p className="text-sm text-muted-foreground mt-1">Todas as falhas com motivos agrupados</p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // CAMPAIGN REPORT
  if (reportType === "campaign") {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => { setReportType(null); setDispatches([]); setContacts([]); setSelectedCampaignId(""); }}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-foreground">Relatório por Campanha</h1>
            <p className="text-muted-foreground text-sm">Selecione uma campanha para gerar o relatório</p>
          </div>
        </div>

        <Card className="border-border">
          <CardContent className="pt-6">
            <div className="flex flex-col sm:flex-row gap-4">
              <Select value={selectedCampaignId} onValueChange={(v) => { setSelectedCampaignId(v); fetchCampaignReport(v); }}>
                <SelectTrigger className="sm:w-80 bg-secondary border-border">
                  <SelectValue placeholder="Selecionar campanha..." />
                </SelectTrigger>
                <SelectContent>
                  {campaigns.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        {selectedCampaign && dispatches.length > 0 && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
              {[
                { label: "Total", value: campaignStats.total, cls: "text-foreground" },
                { label: "Enviados", value: campaignStats.sent, cls: "text-primary" },
                { label: "Entregues", value: campaignStats.delivered, cls: "text-[hsl(var(--success))]" },
                { label: "Lidos", value: campaignStats.read, cls: "text-emerald-400" },
                { label: "Falhas", value: campaignStats.failed, cls: "text-destructive" },
              ].map((s) => (
                <Card key={s.label} className="border-border">
                  <CardContent className="pt-4 pb-4 text-center">
                    <p className="text-sm text-muted-foreground">{s.label}</p>
                    <p className={`text-2xl font-bold ${s.cls}`}>{s.value}</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            <Card className="border-border">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base">Detalhamento por Contato</CardTitle>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={exportCampaignCsv}>
                    <FileSpreadsheet className="h-4 w-4 mr-1" /> CSV
                  </Button>
                  <Button size="sm" variant="outline" onClick={exportCampaignPdf}>
                    <Download className="h-4 w-4 mr-1" /> PDF
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="rounded-lg border border-border overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-secondary/50">
                        <TableHead>Telefone</TableHead>
                        <TableHead className="hidden sm:table-cell">Contato</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="hidden md:table-cell">Enviado em</TableHead>
                        <TableHead className="hidden lg:table-cell">Erro</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {dispatches.map((d) => {
                        const c = contactMap[d.contact_id];
                        return (
                          <TableRow key={d.id}>
                            <TableCell className="font-mono text-sm">{c?.phone || "—"}</TableCell>
                            <TableCell className="hidden sm:table-cell">{c?.name || "—"}</TableCell>
                            <TableCell>{statusBadge(d.status)}</TableCell>
                            <TableCell className="hidden md:table-cell">{d.sent_at ? format(new Date(d.sent_at), "dd/MM/yyyy HH:mm") : "—"}</TableCell>
                            <TableCell className="text-sm text-muted-foreground hidden lg:table-cell">{d.error_message || "—"}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </>
        )}

        {selectedCampaignId && !loading && dispatches.length === 0 && (
          <Card className="border-border">
            <CardContent className="py-16 text-center">
              <FileText className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <p className="text-muted-foreground">Nenhum disparo encontrado para esta campanha.</p>
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  // CONSOLIDATED REPORT
  if (reportType === "consolidated") {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => { setReportType(null); setDispatches([]); }}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-foreground">Relatório Consolidado</h1>
            <p className="text-muted-foreground text-sm">Visão geral de todas as campanhas em um período</p>
          </div>
        </div>

        <Card className="border-border">
          <CardContent className="pt-6">
            <div className="flex flex-col sm:flex-row gap-4 sm:items-end">
              <div className="flex-1 sm:flex-none">
                <label className="text-sm text-muted-foreground mb-1 block">Data início</label>
                <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="bg-secondary border-border w-full sm:w-44" />
              </div>
              <div className="flex-1 sm:flex-none">
                <label className="text-sm text-muted-foreground mb-1 block">Data fim</label>
                <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="bg-secondary border-border w-full sm:w-44" />
              </div>
              <Button onClick={fetchConsolidated} disabled={loading}>
                <Calendar className="h-4 w-4 mr-2" /> Gerar Relatório
              </Button>
            </div>
          </CardContent>
        </Card>

        {consolidatedRows.length > 0 && (
          <Card className="border-border">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Campanhas no Período</CardTitle>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={exportConsolidatedCsv}>
                  <FileSpreadsheet className="h-4 w-4 mr-1" /> CSV
                </Button>
                <Button size="sm" variant="outline" onClick={exportConsolidatedPdf}>
                  <Download className="h-4 w-4 mr-1" /> PDF
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="rounded-lg border border-border overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-secondary/50">
                      <TableHead>Campanha</TableHead>
                      <TableHead className="hidden sm:table-cell">Data</TableHead>
                      <TableHead className="text-right">Enviados</TableHead>
                      <TableHead className="text-right hidden sm:table-cell">Entregues</TableHead>
                      <TableHead className="text-right hidden md:table-cell">Lidos</TableHead>
                      <TableHead className="text-right">Falhas</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {consolidatedRows.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="font-medium">{r.name}</TableCell>
                        <TableCell className="hidden sm:table-cell">{r.date ? format(new Date(r.date), "dd/MM/yyyy") : "—"}</TableCell>
                        <TableCell className="text-right text-primary">{r.sent}</TableCell>
                        <TableCell className="text-right text-[hsl(var(--success))] hidden sm:table-cell">{r.delivered}</TableCell>
                        <TableCell className="text-right text-emerald-400 hidden md:table-cell">{r.read}</TableCell>
                        <TableCell className="text-right text-destructive">{r.failed}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow className="bg-secondary/30 font-bold">
                      <TableCell>TOTAL</TableCell>
                      <TableCell className="hidden sm:table-cell" />
                      {(() => {
                        const t = consolidatedRows.reduce((a, r) => ({ sent: a.sent + r.sent, delivered: a.delivered + r.delivered, read: a.read + r.read, failed: a.failed + r.failed }), { sent: 0, delivered: 0, read: 0, failed: 0 });
                        return (
                          <>
                            <TableCell className="text-right text-primary">{t.sent}</TableCell>
                            <TableCell className="text-right text-[hsl(var(--success))] hidden sm:table-cell">{t.delivered}</TableCell>
                            <TableCell className="text-right text-emerald-400 hidden md:table-cell">{t.read}</TableCell>
                            <TableCell className="text-right text-destructive">{t.failed}</TableCell>
                          </>
                        );
                      })()}
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
            </CardContent>
          </Card>
        )}

        {dispatches.length === 0 && !loading && dateFrom && dateTo && (
          <Card className="border-border">
            <CardContent className="py-16 text-center">
              <BarChart3 className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <p className="text-muted-foreground">Nenhum disparo encontrado no período selecionado.</p>
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  // FAILURES REPORT
  if (reportType === "failures") {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => { setReportType(null); setDispatches([]); setContacts([]); }}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-foreground">Relatório de Falhas</h1>
            <p className="text-muted-foreground text-sm">Todas as falhas de envio com motivos agrupados</p>
          </div>
        </div>

        <Card className="border-border">
          <CardContent className="pt-6">
            <div className="flex flex-col sm:flex-row gap-4 sm:items-end">
              <div className="flex-1 sm:flex-none">
                <label className="text-sm text-muted-foreground mb-1 block">Data início</label>
                <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="bg-secondary border-border w-full sm:w-44" />
              </div>
              <div className="flex-1 sm:flex-none">
                <label className="text-sm text-muted-foreground mb-1 block">Data fim</label>
                <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="bg-secondary border-border w-full sm:w-44" />
              </div>
              <Button onClick={fetchFailures} disabled={loading} variant="destructive">
                <AlertTriangle className="h-4 w-4 mr-2" /> Gerar Relatório
              </Button>
            </div>
          </CardContent>
        </Card>

        {dispatches.length > 0 && (
          <>
            <Card className="border-border">
              <CardHeader>
                <CardTitle className="text-base">Agrupamento por Motivo</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-3">
                  {failureGroups.map((g) => (
                    <div key={g.reason} className="flex items-center gap-2 rounded-lg bg-destructive/10 px-4 py-2">
                      <span className="text-sm text-foreground">{g.reason}</span>
                      <Badge variant="destructive">{g.count}</Badge>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="border-border">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base">Detalhamento de Falhas</CardTitle>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={exportFailuresCsv}>
                    <FileSpreadsheet className="h-4 w-4 mr-1" /> CSV
                  </Button>
                  <Button size="sm" variant="outline" onClick={exportFailuresPdf}>
                    <Download className="h-4 w-4 mr-1" /> PDF
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="rounded-lg border border-border overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-secondary/50">
                        <TableHead>Campanha</TableHead>
                        <TableHead>Número</TableHead>
                        <TableHead>Motivo</TableHead>
                        <TableHead className="text-right">Tentativas</TableHead>
                        <TableHead>Data</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {dispatches.map((d) => {
                        const c = contactMap[d.contact_id];
                        const camp = campaigns.find((ca) => ca.id === d.campaign_id);
                        return (
                          <TableRow key={d.id}>
                            <TableCell className="font-medium">{camp?.name || "—"}</TableCell>
                            <TableCell className="font-mono text-sm">{c?.phone || "—"}</TableCell>
                            <TableCell className="text-destructive">{d.error_message || "Desconhecido"}</TableCell>
                            <TableCell className="text-right">{d.attempts || 0}</TableCell>
                            <TableCell>{d.sent_at ? format(new Date(d.sent_at), "dd/MM/yyyy HH:mm") : "—"}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </>
        )}

        {dispatches.length === 0 && !loading && dateFrom && dateTo && (
          <Card className="border-border">
            <CardContent className="py-16 text-center">
              <AlertTriangle className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <p className="text-muted-foreground">Nenhuma falha encontrada no período. Ótimas notícias! 🎉</p>
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  return null;
}
