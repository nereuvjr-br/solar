// Os avisos da usina, calculados no telefone com a leitura mais recente (as mesmas regras do painel na web).
import { num } from "./formato";
import type { Leitura } from "./tipos";

export type Gravidade = "critical" | "warning" | "info";
export interface Aviso { id: string; gravidade: Gravidade; titulo: string; texto: string; detalhe?: string }

const I_MAX_PV = 26, TEMP_AVISO = 65, TEMP_CRITICA = 75, V_MIN = 200, V_MAX = 253, F_MIN = 59.5, F_MAX = 60.5, PF_MIN = 0.85;
const ATRASO_AVISO_S = 360, ATRASO_CRITICO_S = 900;

export function avisosDaLeitura(d: Leitura | null, solFirme: boolean): Aviso[] {
  if (!d) return [];
  const a: Aviso[] = [];
  const atraso = d.delta_s ?? 0;
  const minutos = Math.round(atraso / 60);
  if (solFirme && atraso > ATRASO_CRITICO_S) {
    return [{
      id: "stale", gravidade: "critical", titulo: "O painel parou de receber dados do inversor",
      texto: "A usina pode continuar gerando, mas não conseguimos ver. Confira se a internet da casa está funcionando e se o inversor está ligado.",
      detalhe: `Última leitura há ${minutos} min`,
    }];
  }
  if (solFirme && atraso > ATRASO_AVISO_S) {
    a.push({ id: "stale", gravidade: "warning", titulo: "Os dados estão atrasados", texto: "Costuma voltar sozinho em alguns minutos.", detalhe: `Última leitura há ${minutos} min` });
  }
  if (d.status_code === 3) {
    a.push({ id: "fault", gravidade: "critical", titulo: "O inversor está com defeito", texto: "Ele avisou que encontrou uma falha. Anote o que aparece no visor e chame o instalador.", detalhe: "Status 3 (Fault)" });
  } else if (Number.isFinite(d.status_code) && ![0, 1, 2, 4].includes(d.status_code)) { // leitura sem o campo não gera aviso
    a.push({ id: "fault_unknown", gravidade: "warning", titulo: "O inversor enviou um aviso que não reconhecemos", texto: "Se continuar por mais de um dia, mostre ao instalador.", detalhe: `Status ${d.status_code}` });
  }
  if (d.temp_inversor >= TEMP_CRITICA) {
    a.push({ id: "temp_crit", gravidade: "critical", titulo: "O inversor está quente demais", texto: "Ele pode se desligar para se proteger. Veja se há algo tampando a ventilação e chame o instalador se não esfriar.", detalhe: `${num(d.temp_inversor, 1)} °C, limite de ${TEMP_CRITICA} °C` });
  } else if (d.temp_inversor >= TEMP_AVISO) {
    a.push({ id: "temp_warn", gravidade: "warning", titulo: "O inversor está mais quente que o normal", texto: "Deixe o espaço em volta dele livre para o ar circular.", detalhe: `${num(d.temp_inversor, 1)} °C, aviso a partir de ${TEMP_AVISO} °C` });
  }
  const maxP = Math.max(d.p_pv1, d.p_pv2), minP = Math.min(d.p_pv1, d.p_pv2);
  const vazia = maxP > 500 && Math.min(d.v_pv1, d.v_pv2) < 50;
  ([[1, d.i_pv1], [2, d.i_pv2]] as const).forEach(([entrada, i]) => {
    if (!Number.isFinite(i)) return; // sem o número, não há o que avisar
    const noLimite = i >= I_MAX_PV;
    if (!noLimite && (vazia || i < I_MAX_PV * 0.9)) return;
    a.push({
      id: `i_pv${entrada}_${noLimite ? "crit" : "warn"}`, gravidade: "warning",
      titulo: noLimite ? "Parte do sol está sendo desperdiçada agora" : "As placas estão perto do limite do inversor",
      texto: noLimite ? "As placas mandam mais energia do que a entrada do inversor aceita, e o excesso se perde. Mostre este aviso ao instalador." : "É comum com sol muito forte. Se passar do limite, parte da energia se perde.",
      detalhe: `Entrada PV${entrada}: ${num(i, 1)} A de ${I_MAX_PV} A`,
    });
  });
  if (vazia) {
    const livre = d.v_pv2 < d.v_pv1 ? 2 : 1;
    a.push({ id: "mppt_vazia", gravidade: "warning", titulo: "A usina pode estar gerando menos do que poderia", texto: "O inversor tem duas entradas para as placas, mas só uma está em uso. Peça ao instalador para conferir a ligação.", detalhe: `Entrada PV${livre} sem placas` });
  } else if (maxP > 150 && (maxP - minP) / maxP >= 0.4) {
    a.push({ id: "string_div", gravidade: "warning", titulo: "Um grupo de placas está gerando bem menos que o outro", texto: "Pode ser sombra ou sujeira. Veja se há folhas, poeira ou algo cobrindo as placas.", detalhe: `PV1 ${num(d.p_pv1)} W, PV2 ${num(d.p_pv2)} W` });
  }
  const gerando = d.p_pv1 + d.p_pv2 > 50 || d.status_code === 2;
  const v = d.v_l1 ?? 0;
  if (gerando && v < 50 && Math.max(d.v_pv1, d.v_pv2) > 150) {
    a.push({ id: "v_grid_off", gravidade: "critical", titulo: "O inversor está desligado da rede", texto: "Há sol nas placas, mas a energia não está saindo. Veja se faltou luz na casa ou se o disjuntor do solar está desligado. Se ele cair de novo, chame o instalador.", detalhe: `${num(v)} V na saída, ${num(Math.max(d.v_pv1, d.v_pv2))} V nas placas` });
  } else if (gerando && v > 0 && (v < V_MIN || v > V_MAX)) {
    const baixa = v < V_MIN;
    a.push({ id: baixa ? "v_grid_low" : "v_grid_high", gravidade: "warning", titulo: baixa ? "A energia da rua está fraca" : "A energia da rua está forte demais", texto: "O problema vem da rede, não das placas. Se acontecer com frequência, avise a Energisa.", detalhe: `${num(v)} V, esperado entre ${V_MIN} e ${V_MAX} V` });
  }
  const f = d.f_grid ?? 0;
  if (gerando && f > 0 && (f < F_MIN || f > F_MAX)) {
    a.push({ id: "freq", gravidade: "warning", titulo: "A energia da rua está instável", texto: "O inversor pode pausar por segurança e volta sozinho quando a rede normalizar.", detalhe: `${num(f, 2)} Hz, esperado perto de 60 Hz` });
  }
  const pf = d.fator_potencia ?? 0;
  if (gerando && pf > 0 && pf < PF_MIN && d.p_ativa_total > 500) {
    a.push({ id: "pf_low", gravidade: "info", titulo: "O inversor está com uma medida fora do comum", texto: "Não exige ação agora. Comente com o instalador na próxima visita.", detalhe: `Fator de potência ${num(pf, 2)}, recomendado ${num(PF_MIN, 2)} ou mais` });
  }
  const ordem: Record<Gravidade, number> = { critical: 0, warning: 1, info: 2 };
  return a.sort((x, y) => ordem[x.gravidade] - ordem[y.gravidade]);
}
