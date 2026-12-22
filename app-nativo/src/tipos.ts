export interface Leitura {
  id: number;
  timestamp: string;
  v_pv1: number; i_pv1: number; p_pv1: number;
  v_pv2: number; i_pv2: number; p_pv2: number;
  v_l1: number; v_l2: number; v_l3: number;
  i_l1: number; i_l2: number; i_l3: number;
  f_grid: number;
  p_ativa_total: number;
  fator_potencia: number;
  e_dia: number;
  e_total: number;
  temp_inversor: number;
  status_code: number;
  online?: boolean;
  delta_s?: number;
  inversor_status?: string;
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

export interface DiaGeracao {
  dia: string; kwh: number; pico_ac_w: number; pico_dc_w: number; temp_max_c: number;
  i_mppt_max_a: number; primeira_leitura: string; leituras: number;
}

export interface Resumo {
  dia: string; total_leituras: number; kwh_dia: number | null; pico_potencia_w: number | null;
  temp_maxima_c: number | null; primeira_leitura: string | null; ultima_leitura: string | null;
}

export type NivelLog = "DEBUG" | "INFO" | "WARNING" | "ERROR" | "CRITICAL";
export interface RegistroLog { id: number; timestamp: string; level: NivelLog; source: string; message: string }
export interface Logs { count: number; logs: RegistroLog[]; sources_disponiveis: string[] }
export interface LogsStats { por_nivel: Partial<Record<NivelLog, number>>; por_source: Record<string, number>; sources: string[] }

export interface Usuario { id: number; login: string; criado_em: string; ultimo_acesso: string | null; master: boolean }
export type Configuracao = Record<string, string | number | boolean | null | undefined>;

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
  /** cobranças que o servidor não reconheceu (falta nas contas lidas antes de existir) */
  outros_rs?: number | null;
  pago_cheio_kwh: number;
  economia_rs: number;
  energia_rs: number;
  saldo_kwh: number | null;
  /** só da geradora: o que foi para a outra casa, o que as placas geraram e o que a casa usou direto delas */
  sobra_kwh: number | null;
  geracao_kwh: number | null;
  autoconsumo_kwh: number | null;
  /** só da recebedora: o crédito novo que chegou no mês */
  recebido_kwh: number | null;
}

/** O que o servidor leu de um PDF (POST /faturas). Com salvar=false, salva vem false e nada foi gravado. */
export interface FaturaLida {
  salva: boolean;
  /** false = já existia uma conta desta casa neste mês (salvar substitui) */
  nova: boolean;
  /** true = a primeira conta desta unidade: vale perguntar antes de salvar */
  unidade_nova: boolean;
  uc: string;
  cidade: string;
  papel: Fatura["papel"];
  referencia: string;
  vencimento: string | null;
  valor_total: number;
  consumo_kwh: number | null;
  compensado_kwh: number | null;
  injetado_kwh: number | null;
  saldo_kwh: number | null;
  /** frases prontas para mostrar */
  avisos: string[];
}

export interface FaturasResumo {
  unidades: { uc: string; papel: Fatura["papel"]; cidade: string }[];
  faturas: Fatura[];
  historico: { uc: string; referencia: string; kwh: number }[];
  totais: {
    /** os meses completos (a conta de todas as casas); pode vir vazia */
    meses: string[];
    injetado_kwh: number; consumo_kwh: number; compensado_kwh: number; pago_cheio_kwh: number;
    pago_rs: number; economia_rs: number; ajuste_gd_rs: number; cip_rs: number; encargos_rs: number; energia_rs: number;
  };
  saldo_atual_kwh: number;
  economia_por_kwh: number | null;
  consumo_medio_mes: number | null;
  injetado_medio_mes: number | null;
}

export interface AvisoServidor {
  id: number;
  timestamp: string;
  alert_id: string;
  severity: "critical" | "warning" | "info";
  title: string;
  message: string;
  resolved: boolean;
  resolved_at?: string | null;
  lido: boolean;
  lido_at?: string | null;
  /** a última vez que o problema se repetiu e quantas vezes foram (ausentes em servidor antigo) */
  ultima_vez?: string | null;
  ocorrencias?: number;
}

/** GET /alertas. banco_id muda se o banco do servidor for recriado; maior_id é o id do aviso mais novo (0 = nenhum). */
export interface RespostaAvisos { alertas: AvisoServidor[]; total_nao_lidos: number; banco_id: string; maior_id: number }

/** GET /sol: horas locais "HH:MM". firme_das e firme_ate = quando o sol já basta para cobrar leitura do inversor. */
export interface Sol { dia: string; nascer: string; por: string; firme_das: string; firme_ate: string; latitude: number; longitude: number }

export interface Eu { id: number; login: string; master: boolean }
export interface Historico { count: number; data: Leitura[] }
