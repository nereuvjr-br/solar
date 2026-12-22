// Os avisos da usina, calculados no telefone com a leitura mais recente (as mesmas regras do painel na web) e juntados aos que o
// servidor tem em aberto: ele acompanha a usina há mais tempo e sabe, por exemplo, que ela não gera há 15 minutos.
import { num } from "./formato";
import { gravidadeDe, mensagemDe, textoDe } from "./textosAvisos";
import type { AvisoServidor, Leitura } from "./tipos";

export type Gravidade = "critical" | "warning" | "info";
export interface Aviso { id: string; gravidade: Gravidade; titulo: string; texto: string; detalhe?: string }

// Os mesmos limites do servidor (collector.py). A temperatura é a de dentro do inversor, que passa de 60 °C em dia normal.
const I_MAX_PV = 26, TEMP_AVISO = 65, TEMP_CRITICA = 75, F_MIN = 59.5, F_MAX = 60.5;
/** Rede de 220 V. O inversor se desliga em 242 V: o aviso tem de vir antes */
export const V_MIN = 202, V_MAX = 238, V_DESLIGA = 242;
const ATRASO_AVISO_S = 360, ATRASO_CRITICO_S = 900;
const ORDEM: Record<Gravidade, number> = { critical: 0, warning: 1, info: 2 };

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
  // os mesmos códigos do servidor (collector.py): 3 e 5 são defeito; 0, 1 e 2 são os normais
  if ([3, 5].includes(d.status_code)) {
    a.push({ id: "fault", gravidade: "critical", titulo: "O inversor está com defeito", texto: "Ele avisou que encontrou uma falha. Anote o que aparece no visor e chame o instalador.", detalhe: `Status ${d.status_code} (Fault)` });
  } else if (Number.isFinite(d.status_code) && ![0, 1, 2].includes(d.status_code)) { // leitura sem o campo não gera aviso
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
  // fora da rede o inversor não gera: com sol firme não dá para exigir "gerando" aqui (a mesma regra do site)
  if ((gerando || solFirme) && v < 50 && Math.max(d.v_pv1, d.v_pv2) > 150) {
    a.push({ id: "v_grid_off", gravidade: "critical", titulo: "O inversor está desligado da rede", texto: "Há sol nas placas, mas a energia não está saindo. Veja se faltou luz na casa ou se o disjuntor do solar está desligado. Se ele cair de novo, chame o instalador.", detalhe: `${num(v)} V na saída, ${num(Math.max(d.v_pv1, d.v_pv2))} V nas placas` });
  } else if (v >= 50 && (d.delta_s ?? 0) <= ATRASO_CRITICO_S && (v < V_MIN || v > V_MAX)) { // parado também vale, mas não a leitura de ontem
    const baixa = v < V_MIN;
    a.push({ id: baixa ? "v_grid_low" : "v_grid_high", gravidade: "warning", titulo: baixa ? "A energia da rua está fraca" : "A tensão no inversor está alta demais",
      texto: baixa ? "O problema vem da rede, não das placas. Se acontecer com frequência, avise a Energisa."
        : `O inversor se desliga sozinho se ela passar de ${V_DESLIGA} V, e volta depois. Parte vem da rua e parte da própria usina, quando ela manda muita energia. Se repetir, peça ao instalador para medir no inversor e no relógio e conferir os cabos.`,
      detalhe: `${num(v, 1)} V, aviso ${baixa ? `abaixo de ${V_MIN}` : `acima de ${V_MAX}`} V` });
  }
  const f = d.f_grid ?? 0;
  if (gerando && f > 0 && (f < F_MIN || f > F_MAX)) {
    a.push({ id: "freq", gravidade: "warning", titulo: "A energia da rua está instável", texto: "O inversor pode pausar por segurança e volta sozinho quando a rede normalizar.", detalhe: `${num(f, 2)} Hz, esperado perto de 60 Hz` });
  }
  return a.sort((x, y) => ORDEM[x.gravidade] - ORDEM[y.gravidade]);
}

/** Nomes diferentes para o mesmo problema, no telefone e no servidor: aparece um só */
const ASSUNTO: Record<string, string | undefined> = {
  stale: "leitura", offline: "leitura", sem_dados: "leitura", v_grid_off: "geracao", sem_producao: "geracao", temp_warn: "temperatura", temp_crit: "temperatura",
  fault: "defeito", fault_unknown: "defeito",
};
const assunto = (id: string) => ASSUNTO[id] ?? id.replace(/^(i_pv\d)_.*/, "$1");

/** O servidor ainda tem um problema em aberto? O que é só informação não conta. */
export const emAberto = (a: AvisoServidor): boolean => !a.resolved && gravidadeDe(a) !== "info";
/** O servidor só encerra o "não está gerando" depois de 3 min gerando. Se uma leitura mais nova já mostra a volta, o cartão não aparece. */
const voltouAGerar = (a: AvisoServidor, d: Leitura) => a.alert_id === "sem_producao" && d.p_ativa_total >= 50 && d.timestamp > (a.ultima_vez ?? a.timestamp);

/** Os avisos da leitura mais os que o servidor tem em aberto. Do mesmo problema fica o mais grave; se empatar, o da leitura, que é mais novo. */
export function juntarAvisos(daLeitura: Aviso[], doServidor: AvisoServidor[], d: Leitura): Aviso[] {
  const abertos = doServidor.filter((a) => emAberto(a) && !voltouAGerar(a, d)).map((a): Aviso => {
    const [texto, ...medida] = mensagemDe(a).split("\n");
    return { id: a.alert_id, gravidade: gravidadeDe(a), titulo: textoDe(a).titulo, texto, detalhe: medida.join("\n") || undefined };
  });
  const todos = [...daLeitura, ...abertos].sort((x, y) => ORDEM[x.gravidade] - ORDEM[y.gravidade]);
  return todos.filter((a, i) => todos.findIndex((b) => assunto(b.id) === assunto(a.id)) === i);
}
