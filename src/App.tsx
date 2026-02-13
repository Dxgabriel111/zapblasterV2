import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import Dashboard from "@/pages/Dashboard";
import Conexao from "@/pages/Conexao";
import Contatos from "@/pages/Contatos";
import Grupos from "@/pages/Grupos";
import Campanhas from "@/pages/Campanhas";
import NovaCampanha from "@/pages/NovaCampanha";
import CampanhaExecucao from "@/pages/CampanhaExecucao";
import Agendamentos from "@/pages/Agendamentos";
import Blacklist from "@/pages/Blacklist";
import Relatorios from "@/pages/Relatorios";
import Configuracoes from "@/pages/Configuracoes";
import Templates from "@/pages/Templates";
import PlaceholderPage from "@/pages/PlaceholderPage";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/conexao" element={<Conexao />} />
            <Route path="/contatos" element={<Contatos />} />
            <Route path="/grupos" element={<Grupos />} />
            <Route path="/campanhas" element={<Campanhas />} />
            <Route path="/campanhas/nova" element={<NovaCampanha />} />
            <Route path="/campanhas/:id" element={<CampanhaExecucao />} />
            <Route path="/templates" element={<Templates />} />
            <Route path="/agendamentos" element={<Agendamentos />} />
            <Route path="/blacklist" element={<Blacklist />} />
            <Route path="/relatorios" element={<Relatorios />} />
            <Route path="/configuracoes" element={<Configuracoes />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
