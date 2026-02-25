// src/types/telemetry.ts — Tipos compartilhados de telemetria

export interface TelemetryRecord {
  id:             number;
  timestamp:      string;
  // DC entrada
  v_pv1:          number;
  i_pv1:          number;
  p_pv1:          number;
  v_pv2:          number;
  i_pv2:          number;
  p_pv2:          number;
  // AC saída trifásica
  v_l1:           number;
  v_l2:           number;
  v_l3:           number;
  i_l1:           number;
  i_l2:           number;
  i_l3:           number;
  f_grid:         number;
  p_ativa_total:  number;
  fator_potencia: number;
  // Acumuladores
  e_dia:          number;
  e_total:        number;
  // Saúde
  temp_inversor:  number;
  status_code:    number;
  // Enriquecido pela API
  online?:        boolean;
  delta_s?:       number;
  inversor_status?: string;
}

export interface HistoryResponse {
  count:   number;
  filters: { start: string | null; end: string | null; limit: number };
  data:    TelemetryRecord[];
}

export interface SummaryResponse {
  dia:              string;
  total_leituras:   number;
  kwh_dia:          number | null;
  pico_potencia_w:  number | null;
  temp_maxima_c:    number | null;
  primeira_leitura: string | null;
  ultima_leitura:   string | null;
}

export interface SystemConfig {
  // Inversor
  inverter_ip:      string;
  inverter_port:    number;
  logger_sn:        number;
  // Modbus
  mb_slave_id:      number;
  // Coleta
  intervalo_normal:  number;
  intervalo_noturno: number;
  // WebSocket
  ws_enabled:       boolean;
  ws_server_url:    string;
  ws_secret_token:  string;
  // API local
  api_host:         string;
  api_port:         number;
  // Banco de dados
  db_path?:         string;
  // Sistema
  system_start_date?: string;
  // Telegram
  telegram_enabled?:    boolean;
  telegram_bot_token?:  string;
  telegram_chat_id?:    string;
  telegram_cooldown_s?: number;
  // Localização
  latitude?:        number;
  longitude?:       number;
  // Segurança / Acesso
  admin_user?:                  string;
  admin_password?:              string;
  jwt_secret_key?:              string;
  jwt_algorithm?:               string;
  access_token_expire_minutes?: number;
  // Blocos Modbus
  bloco_a_start?:   number;
  bloco_a_count?:   number;
  bloco_b_start?:   number;
  bloco_b_count?:   number;
  bloco_c_start?:   number;
  bloco_c_count?:   number;
  // Registradores — Status / Energia
  reg_status?:      number;
  reg_temp?:        number;
  reg_e_dia?:       number;
  reg_e_total?:     number;
  // Registradores — DC (MPPT)
  reg_v_pv1?:       number;
  reg_i_pv1?:       number;
  reg_v_pv2?:       number;
  reg_i_pv2?:       number;
  // Registradores — AC (Grid)
  reg_v_l1?:        number;
  reg_v_l2?:        number;
  reg_v_l3?:        number;
  reg_i_l1?:        number;
  reg_i_l2?:        number;
  reg_i_l3?:        number;
  reg_f_grid?:      number;
  reg_p_total?:     number;
  reg_pf?:          number;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
}

export interface MonthlyAvgResponse {
  avg_kwh_per_month: number | null;
  avg_kwh_per_day:   number | null;
  total_kwh:         number | null;
  days_counted:      number;
  start_date:        string;
  last_day?:         string;
  months_detail?:    Record<string, number>;
  method?:           "e_dia" | "e_total";
  note?:             string;
}

export const STATUS_LABEL: Record<number, string> = {
  0: "Standby",
  1: "Checking",
  2: "Online",
  3: "Fault",
  4: "Updating",
};

export const STATUS_COLOR: Record<number, string> = {
  0: "text-yellow-500",
  1: "text-blue-500",
  2: "text-green-500",
  3: "text-red-500",
  4: "text-purple-500",
};

// ─── Alertas ──────────────────────────────────────────────────────────────────

export interface AlertRecord {
  id:          number;
  timestamp:   string;
  alert_id:    string;
  severity:    "critical" | "warning" | "info";
  title:       string;
  message:     string;
  resolved:    boolean;
  resolved_at: string | null;
  lido:        boolean;
  lido_at:     string | null;
}

export interface AlertsResponse {
  alertas:          AlertRecord[];
  total_nao_lidos:  number;
}

// ─── Logs ─────────────────────────────────────────────────────────────────────

export type LogLevel = "DEBUG" | "INFO" | "WARNING" | "ERROR" | "CRITICAL";

export interface LogRecord {
  id:        number;
  timestamp: string;
  level:     LogLevel;
  source:    string;
  message:   string;
  extra?:    string | null;
}

export interface LogsResponse {
  count:   number;
  logs:    LogRecord[];
  stats: {
    por_nivel:  Partial<Record<LogLevel, number>>;
    por_source: Record<string, number>;
  };
  sources_disponiveis: string[];
}

export interface LogsStatsResponse {
  por_nivel:  Partial<Record<LogLevel, number>>;
  por_source: Record<string, number>;
  sources:    string[];
}
