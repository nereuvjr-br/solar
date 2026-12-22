// src/hooks/useAlerts.ts — Sistema centralizado de alertas
import { useMemo } from "react";
import { num } from "@/lib/format";
import type { TelemetryRecord } from "@/types/telemetry";

export type AlertSeverity = "critical" | "warning" | "info";

export interface Alert {
  id:       string;
  severity: AlertSeverity;
  title:    string;
  message:  string;
  /** Medida que gerou o aviso, para mostrar ao instalador */
  detalhe?: string;
  link?:    { href: string; texto: string };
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

export function useAlerts(d: TelemetryRecord | null, solFirme: boolean): Alert[] {
  return useMemo(() => {
    if (!d) return [];
    const alerts: Alert[] = [];
    const n = (v: number, casas = 1) => num(v, casas);

    // Sem leitura com sol firme. De noite o inversor desliga, então o silêncio é normal.
    const minutos = Math.round((d.delta_s ?? 0) / 60);
    if (solFirme && (d.delta_s ?? 0) > STALE_CRIT_S) {
      alerts.push({
        id: "stale", severity: "critical",
        title: "O painel parou de receber dados do inversor",
        message: "A usina pode continuar gerando, mas não conseguimos ver. Confira se a internet da casa está funcionando e se o inversor está ligado.",
        detalhe: `Última leitura há ${minutos} min`,
      });
      return alerts; // as outras medidas são antigas e não dizem nada sobre agora
    } else if (solFirme && (d.delta_s ?? 0) > STALE_WARN_S) {
      alerts.push({
        id: "stale", severity: "warning",
        title: "Os dados estão atrasados",
        message: "Costuma voltar sozinho em alguns minutos.",
        detalhe: `Última leitura há ${minutos} min`,
      });
    }

    // Os mesmos códigos do servidor (collector.py): 3 e 5 são defeito; 0, 1 e 2 são os normais
    if ([3, 5].includes(d.status_code)) {
      alerts.push({
        id: "fault", severity: "critical",
        title: "O inversor está com defeito",
        message: "Ele avisou que encontrou uma falha. Anote o que aparece no visor e chame o instalador.",
        detalhe: `Status ${d.status_code} (Fault)`,
      });
    } else if (![0, 1, 2].includes(d.status_code)) {
      alerts.push({
        id: "fault_unknown", severity: "warning",
        title: "O inversor enviou um aviso que não reconhecemos",
        message: "Se continuar por mais de um dia, mostre ao instalador.",
        detalhe: `Status ${d.status_code}`,
      });
    }

    if (d.temp_inversor >= TEMP_CRIT) {
      alerts.push({
        id: "temp_crit", severity: "critical",
        title: "O inversor está quente demais",
        message: "Ele pode se desligar para se proteger. Veja se há algo tampando a ventilação e chame o instalador se não esfriar.",
        detalhe: `${n(d.temp_inversor)} °C, limite de ${TEMP_CRIT} °C`,
      });
    } else if (d.temp_inversor >= TEMP_WARN) {
      alerts.push({
        id: "temp_warn", severity: "warning",
        title: "O inversor está mais quente que o normal",
        message: "Deixe o espaço em volta dele livre para o ar circular.",
        detalhe: `${n(d.temp_inversor)} °C, aviso a partir de ${TEMP_WARN} °C`,
      });
    }

    const maxP = Math.max(d.p_pv1, d.p_pv2);
    const minP = Math.min(d.p_pv1, d.p_pv2);
    const vazia = maxP > 500 && Math.min(d.v_pv1, d.v_pv2) < 50;

    // Corrente no limite não é perigo: o inversor corta o excesso, e essa energia se perde.
    ([[1, d.i_pv1], [2, d.i_pv2]] as const).forEach(([entrada, i]) => {
      const noLimite = i >= I_MAX_PV;
      // Com uma entrada vazia, "perto do limite" tem a mesma causa do aviso abaixo
      if (!noLimite && (vazia || i < I_MAX_PV * 0.9)) return;
      alerts.push({
        id: `i_pv${entrada}_${noLimite ? "crit" : "warn"}`, severity: "warning",
        title: noLimite ? "Parte do sol está sendo desperdiçada agora" : "As placas estão perto do limite do inversor",
        message: noLimite
          ? "As placas estão mandando mais energia do que a entrada do inversor aceita, e o excesso se perde. Mostre este aviso ao instalador."
          : "É comum com sol muito forte. Se passar do limite, parte da energia se perde.",
        detalhe: `Entrada PV${entrada}: ${n(i)} A de ${I_MAX_PV} A`,
      });
    });

    if (vazia) {
      const livre = d.v_pv2 < d.v_pv1 ? 2 : 1;
      alerts.push({
        id: "mppt_vazia", severity: "warning",
        title: "A usina pode estar gerando menos do que poderia",
        message: "O inversor tem duas entradas para as placas, mas só uma está em uso. Peça ao instalador para conferir a ligação.",
        detalhe: `Entrada PV${livre} sem placas`,
        link: { href: "/usina", texto: "Ver o que pedir ao instalador" },
      });
    } else if (maxP > 150 && (maxP - minP) / maxP >= 0.4) {
      alerts.push({
        id: "string_div", severity: "warning",
        title: "Um grupo de placas está gerando bem menos que o outro",
        message: "Pode ser sombra ou sujeira. Veja se há folhas, poeira ou algo cobrindo as placas.",
        detalhe: `PV1 ${n(d.p_pv1, 0)} W, PV2 ${n(d.p_pv2, 0)} W`,
      });
    }

    // A rede só é avaliada com o inversor gerando; em repouso as medidas não valem
    const gerando = d.p_pv1 + d.p_pv2 > 50 || d.status_code === 2;
    const v = d.v_l1 ?? 0;
    // Fora da rede o inversor não gera, então com sol firme não dá para exigir "gerando" aqui
    if ((gerando || solFirme) && v < 50 && Math.max(d.v_pv1, d.v_pv2) > 150) {
      alerts.push({
        id: "v_grid_off", severity: "critical",
        title: "O inversor está desligado da rede",
        message: "Há sol nas placas, mas a energia não está saindo. Veja se faltou luz na casa ou se o disjuntor do solar está desligado. Se ele cair de novo, chame o instalador.",
        detalhe: `${n(v)} V na saída, ${n(Math.max(d.v_pv1, d.v_pv2))} V nas placas`,
      });
    } else if (gerando && v > 0 && (v < V_GRID_MIN || v > V_GRID_MAX)) {
      const baixa = v < V_GRID_MIN;
      alerts.push({
        id: baixa ? "v_grid_low" : "v_grid_high", severity: "warning",
        title: baixa ? "A energia da rua está fraca" : "A energia da rua está forte demais",
        message: "O problema vem da rede, não das placas. Se acontecer com frequência, avise a Energisa.",
        detalhe: `${n(v)} V, esperado entre ${V_GRID_MIN} e ${V_GRID_MAX} V`,
      });
    }
    const f = d.f_grid ?? 0;
    if (gerando && f > 0 && (f < F_GRID_MIN || f > F_GRID_MAX)) {
      alerts.push({
        id: "freq", severity: "warning",
        title: "A energia da rua está instável",
        message: "O inversor pode pausar por segurança e volta sozinho quando a rede normalizar.",
        detalhe: `${n(f, 2)} Hz, esperado perto de 60 Hz`,
      });
    }
    const pf = d.fator_potencia ?? 0;
    if (gerando && pf > 0 && pf < PF_MIN && d.p_ativa_total > 500) {
      alerts.push({
        id: "pf_low", severity: "info",
        title: "O inversor está com uma medida fora do comum",
        message: "Não exige ação agora. Comente com o instalador na próxima visita.",
        detalhe: `Fator de potência ${n(pf, 2)}, recomendado ${n(PF_MIN, 2)} ou mais`,
      });
    }

    const order: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };
    return alerts.sort((a, b) => order[a.severity] - order[b.severity]);
  }, [d, solFirme]);
}
