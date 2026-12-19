// src/components/Sidebar.tsx
"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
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
  Receipt,
  Gauge,
  PanelsTopLeft,
  Menu,
  Users,
  X,
} from "lucide-react";
import { LinkApp } from "@/components/BaixarApp";
import { useEu } from "@/components/Acesso";
import { useLeitura } from "@/hooks/useLeitura";
import { num } from "@/lib/format";
import { useAlerts } from "@/hooks/useAlerts";
import { AlertBadge } from "@/components/AlertPanel";
import { useSunriseSunset } from "@/hooks/useSunriseSunset";

const NAV = [
  { href: "/",          label: "Início",   icon: LayoutDashboard },
  { href: "/completo",  label: "Painel completo", icon: Gauge },
  { href: "/contas",    label: "Contas de luz", icon: Receipt },
  { href: "/usina",     label: "Usina",       icon: PanelsTopLeft },
  { href: "/alertas",   label: "Alertas",     icon: Bell },
  { href: "/historico", label: "Histórico",   icon: BarChart2 },
  { href: "/logs",      label: "Logs",        icon: Terminal },
  { href: "/usuarios",  label: "Usuários",    icon: Users },
  { href: "/config",    label: "Configuração", icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();
  const [aberto, setAberto] = useState(false);
  const { data: eu } = useEu();
  const { d: data, isLoading } = useLeitura();
  const { solFirme } = useSunriseSunset();
  const alerts = useAlerts(data, solFirme);
  const alertCount = alerts.length;
  const hasCritical = alerts.some((a) => a.severity === "critical");

  // Unread count from DB (polling every 60s)
  const { data: alertsCountData } = useSWR(
    "alerts-count",
    () => api.alertsCount(),
    { refreshInterval: 60_000, revalidateOnFocus: true }
  );
  const dbUnreadCount = alertsCountData?.count ?? 0;

  // Recarrega a página para não sobrar nenhum dado da sessão na memória
  const handleLogout = async () => {
    try {
      await api.logout();
      window.location.replace("/login");
    } catch {
      alert("Não foi possível sair. Confira a conexão e tente de novo.");
    }
  };

  return (
    <>
    {/* Barra superior no celular */}
    <div className="md:hidden fixed top-0 inset-x-0 h-14 px-4 flex items-center gap-3 bg-gray-900 border-b border-gray-800 z-40">
      <button type="button" onClick={() => setAberto(true)} aria-label="Abrir menu" className="p-2 -ml-2 text-gray-300">
        <Menu size={20} />
      </button>
      <span className="text-sm font-bold text-white">Deye Bridge</span>
    </div>
    {aberto && <div className="md:hidden fixed inset-0 bg-black/60 z-40" onClick={() => setAberto(false)} />}

    <aside className={clsx(
      "peer menu fixed left-0 top-0 h-dvh w-64 bg-gray-900 border-r border-gray-800 flex flex-col z-50 transition-transform md:translate-x-0 md:visible",
      aberto ? "translate-x-0" : "-translate-x-full invisible",
    )}>
      <button type="button" onClick={() => setAberto(false)} aria-label="Fechar menu" className="md:hidden absolute right-3 top-5 p-2 text-gray-400">
        <X size={18} />
      </button>
      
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
            (data.delta_s ?? 0) <= 900 ? (
              <>
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
                </span>
                <span className="text-xs text-green-400">{data.p_ativa_total > 50 ? `Gerando ${num(data.p_ativa_total / 1000, 1)} kW` : "Ligado, sem sol"}</span>
              </>
            ) : (
              <>
                <span className={clsx("w-2 h-2 rounded-full", hasCritical ? "bg-red-500" : "bg-blue-500")} />
                <span className={clsx("text-xs", hasCritical ? "text-red-400" : "text-blue-400")}>{hasCritical ? "Sem notícias da usina" : "Em repouso"}</span>
              </>
            )
          ) : isLoading ? (
            <>
              <span className="w-2 h-2 rounded-full bg-yellow-500 animate-pulse" />
              <span className="text-xs text-yellow-400">Conectando...</span>
            </>
          ) : (
            <>
              <WifiOff size={12} className="text-red-400" />
              <span className="text-xs text-red-400">Sem conexão</span>
            </>
          )}
        </div>
        {data && (
          <p className="text-xs text-gray-400 mt-1">
            Hoje: {num(data.e_dia, 1)} kWh
          </p>
        )}
      </div>

      {/* Navegação */}
      <nav className="flex-1 px-4 py-6 space-y-1 overflow-y-auto">
        {NAV.filter(({ href }) => href !== "/config" || eu?.master).map(({ href, label: nome, icon: Icon }) => {
          const label = href === "/usuarios" && !eu?.master ? "Meu PIN" : nome;
          return (
          <Link
            key={href}
            href={href}
            onClick={() => setAberto(false)}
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
          );
        })}
        <LinkApp className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-gray-400 hover:text-white hover:bg-gray-800" />
      </nav>

      {/* Logout / User Area */}
      <div className="p-4 mt-auto border-t border-gray-800">
        {eu && <p className="px-4 pb-1 text-xs text-gray-400 truncate" title={eu.login}>{eu.login}</p>}
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all text-sm font-medium text-red-500 hover:bg-red-500/10 active:scale-95 border border-transparent hover:border-red-500/20"
        >
          <LogOut size={18} />
          <span>Sair do Sistema</span>
        </button>
      </div>

    </aside>
    </>
  );
}
