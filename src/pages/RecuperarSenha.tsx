import { useState } from "react";
import { Link } from "react-router-dom";
import { Zap, Mail, Loader2, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";

export default function RecuperarSenha() {
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      toast({ title: "Informe o email", variant: "destructive" });
      return;
    }
    setSubmitting(true);
    await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin,
    });
    setSent(true);
    setSubmitting(false);
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: "#0B0D14" }}>
      <div className="w-full max-w-[420px] rounded-xl p-8" style={{ background: "#1A1D26", border: "1px solid #2A2D36" }}>
        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          <div className="flex items-center gap-2.5 mb-3">
            <div className="p-2 rounded-lg bg-primary/10">
              <Zap className="h-8 w-8 text-primary" />
            </div>
            <span className="text-3xl font-bold text-foreground tracking-tight">ZapBlast</span>
          </div>
          <p className="text-muted-foreground text-sm">Recuperar senha da conta</p>
        </div>

        {sent ? (
          <div className="text-center space-y-4">
            <div className="p-3 rounded-full bg-primary/10 w-fit mx-auto">
              <Mail className="h-8 w-8 text-primary" />
            </div>
            <p className="text-foreground font-medium">Email enviado!</p>
            <p className="text-sm text-muted-foreground">
              Se o email existir, enviamos um link de recuperação. Verifique sua caixa de entrada.
            </p>
            <Link to="/login">
              <Button variant="outline" className="mt-4 border-[#2A2D36]">
                <ArrowLeft className="h-4 w-4 mr-2" /> Voltar para o login
              </Button>
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                type="email"
                placeholder="Email cadastrado"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="pl-10 bg-[#0B0D14] border-[#2A2D36] h-11"
              />
            </div>

            <Button type="submit" className="w-full h-11 text-base" disabled={submitting}>
              {submitting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
              Enviar link de recuperação
            </Button>

            <div className="text-center">
              <Link to="/login" className="text-sm text-primary hover:underline">
                <ArrowLeft className="h-3 w-3 inline mr-1" />
                Voltar para o login
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
