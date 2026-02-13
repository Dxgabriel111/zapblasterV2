import { Send, CheckCheck, Eye, AlertTriangle, Megaphone, Plug } from "lucide-react";

const stats = [
  { title: "Total Enviados", value: "12.458", icon: Send, color: "text-primary" },
  { title: "Taxa de Entrega", value: "97.3%", icon: CheckCheck, color: "text-success" },
  { title: "Taxa de Leitura", value: "68.5%", icon: Eye, color: "text-primary" },
  { title: "Taxa de Falha", value: "2.7%", icon: AlertTriangle, color: "text-destructive" },
  { title: "Campanhas Ativas", value: "4", icon: Megaphone, color: "text-warning" },
  { title: "Status da Conexão", value: "Online", icon: Plug, color: "text-success" },
];

export default function Dashboard() {
  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Dashboard</h1>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {stats.map((stat) => (
          <div
            key={stat.title}
            className="bg-card rounded-lg border p-5 transition-colors duration-200 hover:border-primary/30"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm text-muted-foreground">{stat.title}</span>
              <stat.icon className={`h-5 w-5 ${stat.color}`} />
            </div>
            <p className="text-3xl font-bold">{stat.value}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
