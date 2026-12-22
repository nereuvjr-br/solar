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
  // Saída AC (inversor monofásico: só L1 tem valor)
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

export interface Usuario {
  id: number;
  login: string;
  criado_em: string;
  ultimo_acesso: string | null;
  master: boolean;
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

// ─── Usina ────────────────────────────────────────────────────────────────────

export interface DiaGeracao {
  dia: string;
  kwh: number;
  pico_ac_w: number;
  pico_dc_w: number;
  temp_max_c: number;
  i_mppt_max_a: number;
  primeira_leitura: string;
  leituras: number;
}

export interface Usina {
  placas: number;
  placa_wp: number;
  kwp: number;
  inversor_w: number;
  i_max_mppt_a: number;
  /** Da etiqueta do inversor; podem faltar numa resposta guardada antes da versão 2.1.1 */
  inversor_max_w?: number;
  entrada_max_w?: number;
  placas_max?: number;
  ganho_ligacao_pct?: number;
  inicio: string;
  dias: number;
  previsto_dia_kwh: number;
  previsto_mes_kwh: number;
  entradas: { amostras: number; vazia: 1 | 2 | null; i_max_a: number | null };
  mes: { kwh: number; dias_medidos: number; desde: string | null; previsto_kwh: number };
  e_total_kwh: number | null;
  previsto_total_kwh: number | null;
  desempenho_pct: number | null;
  perda_total_kwh: number | null;
  media_mes_kwh: number | null;
  perda_mes_kwh: number | null;
}

// ─── Faturas ──────────────────────────────────────────────────────────────────

export interface Fatura {
  uc: string;
  referencia: string;
  papel: "geradora" | "recebedora";
  cidade: string;
  leitura_inicio: string | null;
  leitura_fim: string | null;
  dias: number | null;
  vencimento: string;
  valor_total: number;
  consumo_kwh: number;
  tarifa: number | null;
  injetado_kwh: number | null;
  compensado_kwh: number;
  credito_rs: number;
  ajuste_gd_rs: number;
  cip_rs: number;
  bandeira_rs: number;
  encargos_rs: number;
  /** Cobranças que o leitor da conta não conhece */
  outros_rs: number;
  saldo_kwh: number | null;
  pago_cheio_kwh: number;
  economia_rs: number;
  energia_rs: number;
  sobra_kwh: number | null;
  recebido_kwh: number | null;
  geracao_kwh: number | null;
  autoconsumo_kwh: number | null;
}

/** Resposta do envio de um PDF: os números lidos e o que não deu para conferir */
export interface FaturaLida extends Pick<Fatura, "uc" | "cidade" | "papel" | "referencia" | "vencimento"
  | "valor_total" | "consumo_kwh" | "compensado_kwh" | "injetado_kwh" | "saldo_kwh"> {
  salva: boolean;
  nova: boolean;
  unidade_nova: boolean;
  avisos: string[];
}

export interface FaturasResumo {
  unidades: { uc: string; papel: Fatura["papel"]; cidade: string }[];
  faturas: Fatura[];
  historico: { uc: string; referencia: string; kwh: number }[];
  totais: {
    meses: string[];
    injetado_kwh: number; consumo_kwh: number; compensado_kwh: number; pago_cheio_kwh: number;
    pago_rs: number; economia_rs: number; ajuste_gd_rs: number; cip_rs: number;
    encargos_rs: number; outros_rs: number; energia_rs: number;
  };
  consumo_medio_mes: number | null;
  injetado_medio_mes: number | null;
  saldo_atual_kwh: number;
  economia_por_kwh: number | null;
}
