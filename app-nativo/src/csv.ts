// As contas de luz em planilha: um arquivo CSV para o Excel em português (ponto e vírgula entre as colunas, vírgula nos decimais).
import { Directory } from "expo-file-system";

import { composicao } from "./faturas";
import { dataBR, hojeISO } from "./formato";
import type { Fatura, FaturasResumo } from "./tipos";

type Celula = string | number | null | undefined;
const data = (iso: string | null) => (iso ? dataBR(iso) : null);
/** Dinheiro: sempre duas casas */
const rs = (v: number | null | undefined) => (v == null ? null : (Number(v.toFixed(2)) || 0).toFixed(2).replace(".", ","));
/** Medidas: só as casas que existem */
const medida = (v: number | null | undefined, casas = 3) => (v == null ? null : String(Number(v.toFixed(casas)) || 0).replace(".", ","));

// As parcelas saem de composicao(): somadas, dão o valor da conta. A ordem e os nomes são os mesmos da tela.
const PARCELAS = ["Energia puxada da rede", "Desconto dos créditos", "Taxa pelo uso dos fios", "Iluminação pública", "Bandeira tarifária", "Juros e multa", "Outras cobranças"];
const parcela = (nome: string) => (f: Fatura) => rs(composicao(f).find((p) => p.nome === nome)?.valor ?? 0);

const COLUNAS: [string, (f: Fatura) => Celula][] = [
  ["Mês", (f) => `${f.referencia.slice(5, 7)}/${f.referencia.slice(0, 4)}`],
  ["Cidade", (f) => f.cidade],
  ["Unidade", (f) => f.uc],
  ["Casa", (f) => (f.papel === "geradora" ? "Com as placas" : "Recebe créditos")],
  ["Leitura anterior", (f) => data(f.leitura_inicio)],
  ["Leitura atual", (f) => data(f.leitura_fim)],
  ["Dias", (f) => f.dias],
  ["Vencimento", (f) => data(f.vencimento)],
  ["Valor da conta (R$)", (f) => rs(f.valor_total)],
  ["Sem o solar (R$)", (f) => rs(f.valor_total + f.economia_rs)],
  ["Economia (R$)", (f) => rs(f.economia_rs)],
  ["Consumo (kWh)", (f) => medida(f.consumo_kwh)],
  ["Créditos usados (kWh)", (f) => medida(f.compensado_kwh)],
  ["Pago a preço cheio (kWh)", (f) => medida(f.pago_cheio_kwh)],
  ["Enviado para a rede (kWh)", (f) => medida(f.injetado_kwh)],
  ["Sobra para a outra casa (kWh)", (f) => medida(f.sobra_kwh)],
  ["Créditos recebidos (kWh)", (f) => medida(f.recebido_kwh)],
  ["Créditos guardados (kWh)", (f) => medida(f.saldo_kwh)],
  ["Geração das placas (kWh)", (f) => medida(f.geracao_kwh)],
  ["Usado direto das placas (kWh)", (f) => medida(f.autoconsumo_kwh)],
  ["Tarifa (R$/kWh)", (f) => medida(f.tarifa, 6)],
  ...PARCELAS.map((nome): [string, (f: Fatura) => Celula] => [`${nome} (R$)`, parcela(nome)]),
];

function celula(v: Celula): string {
  let t = v == null ? "" : String(v);
  if (/^[=+@\t\r]|^-(?![\d.,]+$)/.test(t)) t = `'${t}`; // o Excel não pode tomar um texto por fórmula
  return /[";\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

/** Uma linha por conta, da mais antiga à mais nova. Começa com a marca que faz o Excel ler os acentos. */
export function csvDasContas(r: Pick<FaturasResumo, "faturas">): string {
  const contas = [...r.faturas].sort((a, b) => a.referencia.localeCompare(b.referencia) || a.papel.localeCompare(b.papel) || a.uc.localeCompare(b.uc));
  const linhas = [COLUNAS.map(([nome]) => nome), ...contas.map((f) => COLUNAS.map(([, valor]) => valor(f)))];
  return `\uFEFF${linhas.map((l) => `${l.map(celula).join(";")}\r\n`).join("")}`;
}

/** Abre a escolha de pasta do Android e grava o arquivo nela. null = a pessoa desistiu. */
export async function guardarCsv(r: Pick<FaturasResumo, "faturas">): Promise<{ nome: string; pasta: string } | null> {
  let pasta: Directory;
  try {
    pasta = await Directory.pickDirectoryAsync();
  } catch (e) {
    if (/cancel/i.test(`${(e as { code?: string })?.code} ${(e as Error)?.message}`)) return null;
    throw e;
  }
  const arquivo = pasta.createFile(`contas-de-luz-${hojeISO()}.csv`, "text/csv"); // se já houver um com este nome, o Android põe "(1)"
  try {
    await arquivo.write(csvDasContas(r));
  } catch (e) {
    try { arquivo.delete(); } catch { /* ficou vazio na pasta */ }
    throw e;
  }
  return { nome: arquivo.name.replace(/^.*:/, ""), pasta: pasta.name.replace(/^.*:/, "") }; // o endereço vem como "primary:Documents"
}
