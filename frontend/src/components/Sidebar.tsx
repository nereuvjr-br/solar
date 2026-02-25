// src/components/Sidebar.tsx
"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import useSWR from "swr";
import clsx from "clsx";
import {
  LayoutDashboard,
  BarChart2,
  Settings,
  LogOut,
  Sun,
  Wifi,
  WifiOff,
  Bell,
  Terminal,
} from "lucide-react";
import { useSolarTelemetry } from "@/hooks/useSolarTelemetry";
import { useAlerts } from "@/hooks/useAlerts";
import { AlertBadge } from "@/components/AlertPanel";
import { useSunriseSunset } from "@/hooks/useSunriseSunset";

const NAV = [
  { href: "/",          label: "Dashboard",   icon: LayoutDashboard },
  { href: "/alertas",   label: "Alertas",     icon: Bell },
  { href: "/historico", label: "Histórico",   icon: BarChart2 },
  { href: "/logs",      label: "Logs",        icon: Terminal },
  { href: "/config",    label: "Configuração", icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { status: wsStatus, data: wsData } = useSolarTelemetry();

  // REST polling como fallback — mesmo padrão do dashboard
  const { data: restData } = useSWR(
    "current-sidebar",
    () => api.current(),
    { refreshInterval: 30000, revalidateOnFocus: true }
  );

  // WS tem prioridade; REST é fallback
  const data = wsData ?? restData ?? null;
  const status = wsData
    ? wsStatus
    : restData
    ? "online"
    : wsStatus;

  const { nowSolar, solarLoading } = useSunriseSunset();
  const alerts = useAlerts(data ?? null, nowSolar, !solarLoading);
  const alertCount = alerts.length;
  const hasCritical = alerts.some((a) => a.severity === "critical");

  // Unread count from DB (polling every 60s)
  const { data: alertsCountData } = useSWR(
    "alerts-count",
    () => api.alertsCount(),
    { refreshInterval: 60_000, revalidateOnFocus: true }
  );
  const dbUnreadCount = alertsCountData?.count ?? 0;

  const handleLogout = () => {
    api.logout();
    router.push("/login");
  };

  // Se estiver na tela de login, não mostra a sidebar
  if (pathname === "/login") return null;

  return (
    <aside className="fixed left-0 top-0 h-screen w-64 bg-gray-900 border-r border-gray-800 flex flex-col z-50">
      
      {/* Brand Header */}
      <div className="flex items-center gap-2 px-5 py-5 border-b border-gray-800">
        <div className="w-8 h-8 rounded-lg bg-solar-500 flex items-center justify-center">
          <Sun size={18} className="text-black" />
        </div>
        <div className="leading-tight">
          <p className="text-sm font-bold text-white">Deye Bridge</p>
          <p className="text-[10px] text-gray-500">SUN-10K-G02P1</p>
        </div>
      </div>

      {/* Status do inversor */}
      <div className="px-5 py-3 border-b border-gray-800">
        <div className="flex items-center gap-2">
          {data ? (
            // Temos dados (WS ou REST) — mostra estado real do inversor
            data.online ? (
              <>
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
                </span>
                <span className="text-xs text-green-400">Online · {data.p_ativa_total ?? 0} W</span>
              </>
            ) : (
              <>
                <span className="w-2 h-2 rounded-full bg-blue-500" />
                <span className="text-xs text-blue-400">Standby</span>
              </>
            )
          ) : wsStatus === "connecting" ? (
            <>
              <span className="w-2 h-2 rounded-full bg-yellow-500 animate-pulse" />
              <span className="text-xs text-yellow-400">Conectando...</span>
            </>
          ) : (
            <>
              <WifiOff size={12} className="text-red-400" />
              <span className="text-xs text-red-400">Offline</span>
            </>
          )}
        </div>
        {data && (
          <p className="text-[10px] text-gray-500 mt-1">
            E hoje: {data.e_dia ?? "–"} kWh · {data.temp_inversor ?? "–"}°C
          </p>
        )}
      </div>

      {/* Navegação */}
      <nav className="flex-1 px-4 py-6 space-y-1">
        {NAV.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className={clsx(
              "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors",
              pathname === href
                ? "bg-solar-500/15 text-solar-400 font-medium"
                : "text-gray-400 hover:text-white hover:bg-gray-800",
            )}
          >
            <Icon size={16} />
            {label}
            {href === "/" && (
              <AlertBadge count={alertCount} hasCritical={hasCritical} />
            )}
            {href === "/alertas" && dbUnreadCount > 0 && (
              <span className="ml-auto inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold bg-orange-500 text-white">
                {dbUnreadCount > 99 ? "99+" : dbUnreadCount}
              </span>
            )}
          </Link>
        ))}
      </nav>

      {/* Logout / User Area */}
      <div className="p-4 mt-auto border-t border-gray-800">
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all text-sm font-medium text-red-500 hover:bg-red-500/10 active:scale-95 border border-transparent hover:border-red-500/20"
        >
          <LogOut size={18} />
          <span>Sair do Sistema</span>
        </button>
      </div>

    </aside>
  );
}
