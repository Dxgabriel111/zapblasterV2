import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AppLayout } from "@/components/AppLayout";
import Login from "@/pages/Login";
import Cadastro from "@/pages/Cadastro";
import RecuperarSenha from "@/pages/RecuperarSenha";
import Dashboard from "@/pages/Dashboard";
import Conexao from "@/pages/Conexao";
import Contatos from "@/pages/Contatos";
import Grupos from "@/pages/Grupos";
import Campanhas from "@/pages/Campanhas";
import NovaCampanha from "@/pages/NovaCampanha";
import CampanhaExecucao from "@/pages/CampanhaExecucao";
import Templates from "@/pages/Templates";
import Agendamentos from "@/pages/Agendamentos";
import Blacklist from "@/pages/Blacklist";
import Relatorios from "@/pages/Relatorios";
import Configuracoes from "@/pages/Configuracoes";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Public routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/cadastro" element={<Cadastro />} />
            <Route path="/recuperar-senha" element={<RecuperarSenha />} />

            {/* Protected routes */}
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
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
      </AuthProvider>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
