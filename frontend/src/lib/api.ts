// src/lib/api.ts — Funções de chamada à API Python (via proxy Next.js)

import type {
  TelemetryRecord,
  HistoryResponse,
  SummaryResponse,
  SystemConfig,
  LoginResponse,
  AlertsResponse,
  LogsResponse,
  LogsStatsResponse,
  LogLevel,
  DiaGeracao,
  Usina,
  FaturasResumo,
} from "@/types/telemetry";

const BASE = "/api/solar";

// Token storage helper
const getToken = () => typeof window !== "undefined" ? localStorage.getItem("auth_token") : null;
const setToken = (token: string | null) => {
  if (token) localStorage.setItem("auth_token", token);
  else localStorage.removeItem("auth_token");
};

async function get<T>(path: string): Promise<T> {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, {
    cache: "no-store",
    headers: {
      ...(token ? { "Authorization": `Bearer ${token}` } : {}),
    },
  });
  
  if (res.status === 401 && !path.includes("/login")) {
    setToken(null);
    // Evita loop de recarga quando a própria tela de login recebe 401
    if (typeof window !== "undefined" && window.location.pathname !== "/login") window.location.href = "/login";
  }

  if (!res.ok) throw new Error(`API error ${res.status}: ${path}`);
  return res.json() as Promise<T>;
}

async function post<T>(path: string, body: any): Promise<T> {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { "Authorization": `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

  if (res.status === 401 && !path.includes("/login")) {
    setToken(null);
    // Evita loop de recarga quando a própria tela de login recebe 401
    if (typeof window !== "undefined" && window.location.pathname !== "/login") window.location.href = "/login";
  }

  if (!res.ok) throw new Error(`API error ${res.status}: ${path}`);
  return res.json() as Promise<T>;
}

export const api = {
  login: (username: string, password: string): Promise<LoginResponse> => {
    const formData = new URLSearchParams();
    formData.append("username", username);
    formData.append("password", password);

    return fetch(`${BASE}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData,
    }).then(async (r) => {
      if (!r.ok) {
        if (r.status === 401) throw new Error("Usuário ou senha inválidos.");
        throw new Error("Erro ao realizar login.");
      }
      const data = await r.json();
      setToken(data.access_token);
      return data;
    });
  },
  logout: () => setToken(null),
  isAuthenticated: () => !!getToken(),
  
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
  importarFatura: async (arquivo: File): Promise<{ nova: boolean; referencia: string; cidade: string }> => {
    const corpo = new FormData();
    corpo.append("arquivo", arquivo);
    const r = await fetch(`${BASE}/faturas`, {
      method: "POST",
      headers: { Authorization: `Bearer ${getToken() ?? ""}` },
      body: corpo,
    });
    const json = await r.json().catch(() => null);
    if (!r.ok) throw new Error(typeof json?.detail === "string" ? json.detail : `Erro ${r.status} ao importar.`);
    return json;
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
  logsPurge: (keep_days = 7) =>
    fetch(`${BASE}/logs/purge?keep_days=${keep_days}`, {
      method: "DELETE",
      headers: { ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
    }).then((r) => r.json()) as Promise<{ deleted: number; kept_days: number }>,
  logFrontend: (level: LogLevel, source: string, message: string) =>
    post<{ ok: boolean }>("/logs/frontend", { level, source, message }),
};
