import {
  LayoutDashboard,
  Plug,
  Users,
  UsersRound,
  Megaphone,
  FileText,
  CalendarClock,
  Ban,
  BarChart3,
  Settings,
} from "lucide-react";
import { NavLink } from "@/components/NavLink";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { usePermissions } from "@/hooks/usePermissions";

interface NavItem {
  title: string;
  url: string;
  icon: React.ComponentType<{ className?: string }>;
  requiredPermission?: string;
}

const items: NavItem[] = [
  { title: "Dashboard", url: "/dashboard", icon: LayoutDashboard },
  { title: "Conexão", url: "/conexao", icon: Plug, requiredPermission: "canConfigureApi" },
  { title: "Contatos", url: "/contatos", icon: Users, requiredPermission: "canManageContacts" },
  { title: "Grupos", url: "/grupos", icon: UsersRound, requiredPermission: "canManageContacts" },
  { title: "Campanhas", url: "/campanhas", icon: Megaphone },
  { title: "Templates", url: "/templates", icon: FileText, requiredPermission: "canManageTemplates" },
  { title: "Agendamentos", url: "/agendamentos", icon: CalendarClock, requiredPermission: "canManageSchedules" },
  { title: "Blacklist", url: "/blacklist", icon: Ban, requiredPermission: "canManageBlacklist" },
  { title: "Relatórios", url: "/relatorios", icon: BarChart3 },
  { title: "Configurações", url: "/configuracoes", icon: Settings },
];

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const permissions = usePermissions();

  const visibleItems = items.filter((item) => {
    if (!item.requiredPermission) return true;
    if (permissions.loading) return true; // show all while loading
    return (permissions as any)[item.requiredPermission] === true;
  });

  return (
    <Sidebar collapsible="icon">
      <SidebarContent className="pt-4">
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {visibleItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild tooltip={item.title}>
                    <NavLink
                      to={item.url}
                      className="transition-colors duration-200 hover:bg-sidebar-accent"
                      activeClassName="bg-sidebar-accent text-primary font-medium"
                    >
                      <item.icon className="h-5 w-5 shrink-0" />
                      {!collapsed && <span>{item.title}</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
