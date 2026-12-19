// src/lib/api.ts — Funções de chamada à API Python (via proxy Next.js)

import type {
  TelemetryRecord,
  HistoryResponse,
  SummaryResponse,
  SystemConfig,
  Usuario,
  AlertsResponse,
  LogsResponse,
  LogsStatsResponse,
  LogLevel,
  DiaGeracao,
  Usina,
  FaturasResumo,
} from "@/types/telemetry";

const BASE = "/api/solar";

/** A sessão fica num cookie que o navegador envia sozinho; o JavaScript não tem acesso a ele. */
async function pedir<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { cache: "no-store", ...init });
  const corpo = await res.json().catch(() => null);
  if (res.ok) return corpo as T;
  if (res.status === 401 && window.location.pathname !== "/login") window.location.replace("/login");
  throw new Error(typeof corpo?.detail === "string" ? corpo.detail : `Erro ${res.status} ao falar com o servidor.`);
}

const get = <T>(path: string) => pedir<T>(path);
const del = <T>(path: string) => pedir<T>(path, { method: "DELETE" });
const post = <T>(path: string, body: unknown) =>
  pedir<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  // Acesso
  acesso:          () => get<{ primeiro_acesso: boolean; master: string | null }>("/acesso"),
  primeiroUsuario: (codigo: string, senha: string) => post("/primeiro-usuario", { codigo, senha }),
  login:           (login: string, senha: string) => post("/login", { login, senha }),
  logout:          () => post("/logout", {}),
  eu:              () => get<{ id: number; login: string; master: boolean }>("/eu"),
  trocarMinhaSenha: (atual: string, senha: string) => post("/eu/senha", { atual, senha }),
  usuarios:        () => get<{ usuarios: Usuario[] }>("/usuarios"),
  criarUsuario:    (login: string, senha: string) => post("/usuarios", { login, senha }),
  definirSenha:    (id: number, senha: string) => post(`/usuarios/${id}/senha`, { senha }),
  excluirUsuario:  (id: number) => del(`/usuarios/${id}`),

  current:  ()                                      => get<TelemetryRecord>("/current"),
  summary:  (day?: string)                          => get<SummaryResponse>(`/summary${day ? `?day=${day}` : ""}`),
  history:  (start?: string, end?: string, limit = 2880) =>
    get<HistoryResponse>(`/history?${new URLSearchParams({
      ...(start  ? { start }  : {}),
      ...(end    ? { end }    : {}),
      limit: String(limit),
    })}`),
  /** Período inteiro resumido em cerca de `pontos` leituras, para gráficos */
  curva:    (start: string, end: string, pontos = 600) =>
    get<HistoryResponse>(`/history?${new URLSearchParams({ start, end: `${end} 23:59:59`, pontos: String(pontos) })}`),
  config:   ()                                      => get<SystemConfig>("/config"),
  saveConfig: (cfg: Partial<SystemConfig>)          => post<any>("/config", cfg),
  testConnection: (cfg: Partial<SystemConfig>): Promise<{ success: boolean; message: string }> =>
    post("/test_connection", cfg),
  testWS: (cfg: Partial<SystemConfig>): Promise<{ success: boolean; message: string }> =>
    post("/test_ws", cfg),
  ping: () => get<{ status: string; server_time: string }>("/ping"),
  monthlyAvg: () => get<import("@/types/telemetry").MonthlyAvgResponse>("/monthly_avg"),
  telegramTest: (): Promise<{ ok: boolean; message: string }> => post("/telegram/test", {}),

  // Usina e faturas
  diario:  (dias = 90) => get<{ dias: DiaGeracao[] }>(`/diario?dias=${dias}`),
  usina:   ()          => get<Usina>("/usina"),
  faturas: ()          => get<FaturasResumo>("/faturas"),
  importarFatura: (arquivo: File) => {
    const body = new FormData();
    body.append("arquivo", arquivo);
    return pedir<{ nova: boolean; referencia: string; cidade: string }>("/faturas", { method: "POST", body });
  },

  // Alertas
  alerts: (params?: { apenas_nao_lidos?: boolean; apenas_ativos?: boolean; limite?: number }) => {
    const q = new URLSearchParams();
    if (params?.apenas_nao_lidos) q.set("apenas_nao_lidos", "true");
    if (params?.apenas_ativos)    q.set("apenas_ativos", "true");
    if (params?.limite != null)   q.set("limite", String(params.limite));
    const qs = q.toString();
    return get<AlertsResponse>(`/alertas${qs ? `?${qs}` : ""}`);
  },
  alertsCount: () => get<{ count: number }>("/alertas/count"),
  markAlertsRead: (ids: number[]) => post<{ updated: number }>("/alertas/lido", { ids }),
  markAllAlertsRead: () => post<{ updated: number }>("/alertas/lidos-todos", {}),

  // Logs
  logs: (params?: {
    nivel?: LogLevel;
    source?: string;
    limite?: number;
    desde?: string;
    ate?: string;
    busca?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.nivel)   q.set("nivel", params.nivel);
    if (params?.source)  q.set("source", params.source);
    if (params?.limite != null) q.set("limite", String(params.limite));
    if (params?.desde)   q.set("desde", params.desde);
    if (params?.ate)     q.set("ate", params.ate);
    if (params?.busca)   q.set("busca", params.busca);
    const qs = q.toString();
    return get<LogsResponse>(`/logs${qs ? `?${qs}` : ""}`);
  },
  logsStats: () => get<LogsStatsResponse>("/logs/stats"),
  logsPurge: (keep_days = 7) => del<{ deleted: number; kept_days: number }>(`/logs/purge?keep_days=${keep_days}`),
  logFrontend: (level: LogLevel, source: string, message: string) =>
    post<{ ok: boolean }>("/logs/frontend", { level, source, message }),
};
