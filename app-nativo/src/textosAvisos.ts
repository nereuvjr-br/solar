// O que dizer de cada aviso que o servidor grava: o título simples, o que significa e o que fazer. Usado na notificação e na tela
// Avisos. Aviso sem texto aqui (um servidor mais novo) aparece com as palavras do próprio servidor.
import type { AvisoServidor } from "./tipos";

export type Gravidade = AvisoServidor["severity"];
/** O começo do título na notificação */
export const ROTULO: Record<Gravidade, string> = { critical: "🚨 GRAVE", warning: "⚠️ ATENÇÃO", info: "ℹ️ INFORMAÇÃO" };

export interface TextoAviso { titulo: string; significa: string; fazer: string }

const SOL_PERDIDO: TextoAviso = {
  titulo: "Parte do sol está sendo desperdiçada",
  significa: "As placas estão mandando mais energia do que a entrada do inversor aceita, e o excesso se perde. Não é perigoso.",
  fazer: "Mostre este aviso ao instalador. Ele pode dividir as placas entre as entradas do inversor.",
};
const REDE_FORA = "O problema vem da rede da rua, não das placas.";
const TEXTOS: Record<string, TextoAviso | undefined> = {
  fault: {
    titulo: "O inversor está com defeito",
    significa: "O próprio inversor avisou que encontrou uma falha. Ele pode parar de gerar até ser resolvida.",
    fazer: "Anote o que aparece no visor do inversor e chame o instalador.",
  },
  fault_unknown: {
    titulo: "O inversor enviou um aviso que não reconhecemos",
    significa: "O inversor mandou um código que o painel não conhece. Pode não ser nada.",
    fazer: "Se continuar por mais de um dia, mostre ao instalador.",
  },
  sem_producao: {
    titulo: "A usina não está gerando",
    significa: "Há sol nas placas, mas nenhuma energia está saindo do inversor.",
    fazer: "Veja se faltou luz na casa ou se o disjuntor do solar está desligado. Olhe também se há algum aviso no visor do inversor. Se não voltar, ou se o disjuntor cair de novo, chame o instalador.",
  },
  offline: {
    titulo: "Sem comunicação com o inversor",
    significa: "O sol está firme e o inversor não responde. A usina pode continuar gerando, mas não conseguimos ver.",
    fazer: "Confira se o inversor está ligado e se a internet da casa está funcionando.",
  },
  sem_dados: {
    titulo: "O painel parou de receber dados do inversor",
    significa: "Não chega nenhuma leitura nova. A usina pode continuar gerando, mas não conseguimos ver.",
    fazer: "Se não voltar sozinho em alguns minutos, reinicie o servidor do painel.",
  },
  temp_crit: {
    titulo: "O inversor está quente demais",
    significa: "Ele pode se desligar para se proteger do calor.",
    fazer: "Veja se há algo tampando a ventilação do inversor. Se não esfriar, chame o instalador.",
  },
  temp_warn: {
    titulo: "O inversor está mais quente que o normal",
    significa: "O calor diminui a geração e, se subir mais, o inversor pode se desligar.",
    fazer: "Deixe o espaço em volta dele livre para o ar circular.",
  },
  v_grid_low: { titulo: "A energia da rua está fraca", significa: REDE_FORA, fazer: "Se acontecer com frequência, avise a Energisa." },
  v_grid_high: {
    titulo: "A tensão no inversor está alta demais",
    significa: "Perto de 242 V o inversor se desliga sozinho e volta depois. Parte vem da rua e parte da própria usina, quando ela manda muita energia.",
    fazer: "Se repetir, peça ao instalador para medir a tensão no inversor e no relógio e conferir os cabos.",
  },
  freq: {
    titulo: "A energia da rua está instável",
    significa: `${REDE_FORA} O inversor pode pausar por segurança.`,
    fazer: "Não precisa fazer nada: ele volta sozinho quando a rede normalizar.",
  },
  i_pv1_limite: SOL_PERDIDO, i_pv2_limite: SOL_PERDIDO, i_pv1_crit: SOL_PERDIDO, i_pv2_crit: SOL_PERDIDO, // _crit: o nome antigo
  disco_cheio: {
    titulo: "O servidor está ficando sem espaço",
    significa: "Se o disco encher, o painel para de guardar leituras e de avisar problemas.",
    fazer: "Apague do servidor os arquivos que você não usa mais.",
  },
  copia_atrasada: {
    titulo: "A cópia de segurança não está funcionando",
    significa: "O painel continua normal, mas, se o servidor quebrar, as leituras e as contas mais novas se perdem.",
    fazer: "Veja se o servidor tem espaço livre e se o disco das cópias está ligado. Se continuar, peça ajuda a quem cuida do servidor.",
  },
  fora_do_ar: {
    titulo: "O painel ficou fora do ar",
    significa: "O painel passou um tempo desligado, sem leituras e sem avisos. Costuma ser falta de luz ou reinício do servidor. A usina pode ter gerado normalmente.",
    fazer: "Não precisa fazer nada. Se acontecer sempre, veja a tomada e a internet do servidor.",
  },
};

export const textoDe = (a: Pick<AvisoServidor, "alert_id" | "title" | "message">): TextoAviso =>
  TEXTOS[a.alert_id] ?? { titulo: a.title, significa: a.message, fazer: "" };

/** Corrente no limite não é perigo: os registros antigos diziam "grave", mas a sirene não toca por eles. */
export const gravidadeDe = (a: Pick<AvisoServidor, "alert_id" | "severity">): Gravidade => (/^i_pv\d_crit$/.test(a.alert_id) ? "warning" : a.severity);

/** Mensagem de um servidor antigo: primeiro a medida, depois instruções técnicas com "▸" na frente */
const antiga = (a: Pick<AvisoServidor, "message">) => a.message.includes("▸");

/** Só o que foi medido ("75,2 °C, limite de 75 °C"): a última parte da mensagem do servidor. "" quando não há. */
export function medidaDe(a: Pick<AvisoServidor, "alert_id" | "message">): string {
  if (!TEXTOS[a.alert_id]) return ""; // a mensagem inteira já aparece como explicação
  const linhas = a.message.split("\n").map((l) => l.trim()).filter(Boolean);
  return (antiga(a) ? linhas.filter((l) => !/^(▸|Datalogger|Hora:)/.test(l)) : linhas.slice(1)).join("\n");
}

/** O texto da notificação: a mensagem do servidor, ou a explicação simples se a mensagem ainda for a técnica, de um servidor antigo. */
export function mensagemDe(a: Pick<AvisoServidor, "alert_id" | "title" | "message">): string {
  if (!antiga(a) || !TEXTOS[a.alert_id]) return a.message.trim();
  const t = textoDe(a);
  return [`${t.significa} ${t.fazer}`, medidaDe(a)].filter(Boolean).join("\n");
}
