// src/hooks/useAlerts.ts — Sistema centralizado de alertas
import { useMemo } from "react";
import type { TelemetryRecord } from "@/types/telemetry";

export type AlertSeverity = "critical" | "warning" | "info";

export interface Alert {
  id:       string;
  severity: AlertSeverity;
  title:    string;
  message:  string;
}

const I_MAX_PV = 26;     // A — limite por entrada MPPT (Deye SUN-10K)
const TEMP_WARN = 65;    // °C — temperatura elevada (zona de conforto até ~65°C)
const TEMP_CRIT = 75;    // °C — risco de desligamento térmico (spec Deye SUN-10K)
const V_GRID_MIN = 200;  // V — sub-tensão
const V_GRID_MAX = 253;  // V — sobre-tensão (EN 50160: 230V ±10%)
const F_GRID_MIN = 59.5; // Hz — tolerância ±0.5 Hz (padrão ANEEL/ONS: 60 Hz)
const F_GRID_MAX = 60.5; // Hz
const PF_MIN    = 0.85;  // fator de potência baixo
const STALE_WARN_S = 360;  // s — intervalo noturno é 300 s, aviso após 6 min
const STALE_CRIT_S = 900;  // s — crítico só após 15 min (falha real de comunicação)

export function useAlerts(
  d: TelemetryRecord | null,
  isSolarPeriod = true,
  solarLoading  = false,
): Alert[] {
  return useMemo(() => {
    if (!d) return [];

    const alerts: Alert[] = [];

    // ── Inversor offline / sem comunicação ───────────────────────────────────
    const deltaS        = d.delta_s ?? 0;
    const isStandby     = d.status_code === 0;  // Standby = modo noturno esperado
    const canCheckComms = !solarLoading && isSolarPeriod; // Só verifica durante período solar confirmado

    if (canCheckComms && !isStandby && deltaS > STALE_CRIT_S) {
      // Mais de 15 min sem leitura durante o dia e não é standby → falha real de comunicação
      alerts.push({
        id: "stale",
        severity: "critical",
        title: "Inversor sem comunicação",
        message: `Última leitura há ${Math.round(deltaS / 60)} min. Verifique a conexão do datalogger.`,
      });
    } else if (canCheckComms && !isStandby && deltaS > STALE_WARN_S) {
      // Entre 6–15 min e não é standby → aviso (pode ser lentidão de rede)
      alerts.push({
        id: "stale",
        severity: "warning",
        title: "Leitura atrasada",
        message: `Última leitura há ${Math.round(deltaS / 60)} min. Intervalo noturno normal é 5 min.`,
      });
    }
    // Fora do período solar, standby noturno ou API ainda carregando: alertas de comunicação suprimidos.

    // ── Status Fault / código inesperado ─────────────────────────────────────
    if (d.status_code === 3) {
      alerts.push({
        id: "fault",
        severity: "critical",
        title: "⚡ FALHA NO INVERSOR (código 3)",
        message: "O inversor reportou status FAULT. Reinicie o equipamento e verifique o display do inversor. Se persistir, contate suporte técnico.",
      });
    } else if (![0, 1, 2, 4].includes(d.status_code)) {
      // Código fora dos valores conhecidos — pode indicar erro de firmware ou leitura corrompida
      alerts.push({
        id: "fault_unknown",
        severity: "warning",
        title: `Status desconhecido (código ${d.status_code})`,
        message: "O inversor retornou um código de status não reconhecido. Pode ser erro de leitura ou firmware não mapeado.",
      });
    }

    // ── Temperatura ──────────────────────────────────────────────────────────
    if (d.temp_inversor >= TEMP_CRIT) {
      alerts.push({
        id: "temp_crit",
        severity: "critical",
        title: "Temperatura crítica",
        message: `Inversor a ${d.temp_inversor.toFixed(1)}°C (limite: ${TEMP_CRIT}°C). Risco de desligamento térmico.`,
      });
    } else if (d.temp_inversor >= TEMP_WARN) {
      alerts.push({
        id: "temp_warn",
        severity: "warning",
        title: "Temperatura elevada",
        message: `Inversor a ${d.temp_inversor.toFixed(1)}°C (aviso acima de ${TEMP_WARN}°C). Confira a ventilação do ambiente.`,
      });
    }

    // ── Corrente DC MPPT 1 ───────────────────────────────────────────────────
    if (d.i_pv1 >= I_MAX_PV) {
      alerts.push({
        id: "i_pv1_crit",
        severity: "critical",
        title: "Sobrecorrente MPPT 1",
        message: `Corrente de ${d.i_pv1.toFixed(2)} A excede o limite de ${I_MAX_PV} A.`,
      });
    } else if (d.i_pv1 >= I_MAX_PV * 0.9) {
      alerts.push({
        id: "i_pv1_warn",
        severity: "warning",
        title: "Corrente alta — MPPT 1",
        message: `${d.i_pv1.toFixed(2)} A (${((d.i_pv1 / I_MAX_PV) * 100).toFixed(0)}% do limite de ${I_MAX_PV} A).`,
      });
    }

    // ── Corrente DC MPPT 2 ───────────────────────────────────────────────────
    if (d.i_pv2 >= I_MAX_PV) {
      alerts.push({
        id: "i_pv2_crit",
        severity: "critical",
        title: "Sobrecorrente MPPT 2",
        message: `Corrente de ${d.i_pv2.toFixed(2)} A excede o limite de ${I_MAX_PV} A.`,
      });
    } else if (d.i_pv2 >= I_MAX_PV * 0.9) {
      alerts.push({
        id: "i_pv2_warn",
        severity: "warning",
        title: "Corrente alta — MPPT 2",
        message: `${d.i_pv2.toFixed(2)} A (${((d.i_pv2 / I_MAX_PV) * 100).toFixed(0)}% do limite de ${I_MAX_PV} A).`,
      });
    }

    // ── Divergência entre strings ─────────────────────────────────────────────
    const maxP = Math.max(d.p_pv1, d.p_pv2);
    const minP = Math.min(d.p_pv1, d.p_pv2);
    const diffPct = maxP > 150 ? ((maxP - minP) / maxP) * 100 : 0;
    if (diffPct >= 40) {
      alerts.push({
        id: "string_div",
        severity: "warning",
        title: "Divergência entre strings",
        message: `MPPT 1 vs MPPT 2 com ${diffPct.toFixed(0)}% de diferença. Possível sombreamento ou sujeira.`,
      });
    }

    // ── Tensão de rede fora do range ─────────────────────────────────────────
    // Só verifica quando o inversor está ativo (gerando) — em standby a tensão AC
    // pode ser 0 ou irrelevante pois o inversor não está conectado à rede.
    const vl1 = d.v_l1 ?? 0;
    const isGenerating = (d.p_pv1 + d.p_pv2) > 50 || d.status_code === 2;
    if (isGenerating && vl1 > 0) {
      if (vl1 < V_GRID_MIN) {
        alerts.push({
          id: "v_grid_low",
          severity: "warning",
          title: "Sub-tensão na rede",
          message: `Tensão AC L1: ${vl1.toFixed(1)} V (mín esperado: ${V_GRID_MIN} V).`,
        });
      } else if (vl1 > V_GRID_MAX) {
        alerts.push({
          id: "v_grid_high",
          severity: "warning",
          title: "Sobre-tensão na rede",
          message: `Tensão AC L1: ${vl1.toFixed(1)} V (máx esperado: ${V_GRID_MAX} V).`,
        });
      }
    }

    // ── Frequência da rede ───────────────────────────────────────────────────
    const f = d.f_grid ?? 0;
    if (isGenerating && f > 0 && (f < F_GRID_MIN || f > F_GRID_MAX)) {
      alerts.push({
        id: "freq",
        severity: "warning",
        title: "Frequência da rede anormal",
        message: `Frequência: ${f.toFixed(2)} Hz (esperado: ${F_GRID_MIN}–${F_GRID_MAX} Hz — padrão BR 60 Hz).`,
      });
    }

    // ── Fator de potência baixo ───────────────────────────────────────────────
    const pf = d.fator_potencia ?? 0;
    if (isGenerating && pf > 0 && pf < PF_MIN && d.p_ativa_total > 500) {
      alerts.push({
        id: "pf_low",
        severity: "info",
        title: "Fator de potência baixo",
        message: `FP: ${pf.toFixed(2)} (mín recomendado: ${PF_MIN}). Verifique a carga.`,
      });
    }

    // Ordenação: critical → warning → info
    const order: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };
    return alerts.sort((a, b) => order[a.severity] - order[b.severity]);
  }, [d]);
}
