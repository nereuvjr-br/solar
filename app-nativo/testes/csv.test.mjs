// A planilha das contas. Todos os números são inventados.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { falso, limpar, src } from "./apoio.mjs";

const { csvDasContas, guardarCsv } = await src("csv");
const { Directory, File } = await import("expo-file-system");

const conta = (x = {}) => ({
  uc: "101", papel: "geradora", cidade: "Cidade A", referencia: "2026-11", leitura_inicio: "2026-10-05", leitura_fim: "2026-11-04", dias: 30, vencimento: "2026-11-20",
  valor_total: 1234.5, consumo_kwh: 200, compensado_kwh: 150.25, injetado_kwh: 300, credito_rs: 120, ajuste_gd_rs: 30, cip_rs: 15, bandeira_rs: 4, encargos_rs: 1, outros_rs: 0,
  pago_cheio_kwh: 49.75, economia_rs: 90, energia_rs: 1184.5, saldo_kwh: 0, sobra_kwh: 149.75, geracao_kwh: null, autoconsumo_kwh: null, recebido_kwh: null, tarifa: 0.123456, ...x,
});
const ler = (faturas) => {
  const t = csvDasContas({ faturas });
  assert.equal(t[0], "\uFEFF", "sem a marca, o Excel troca os acentos");
  const linhas = t.slice(1).split("\r\n");
  assert.equal(linhas.pop(), "", "a última linha também termina");
  const [cabeca, ...l] = linhas.map((x) => x.split(";"));
  return l.map((c) => { assert.equal(c.length, cabeca.length); return Object.fromEntries(c.map((v, i) => [cabeca[i], v])); });
};
const numero = (t) => Number(t.replace(",", "."));

test("ponto e vírgula, decimais com vírgula, datas do Brasil e nada onde não há valor", () => {
  const [l] = ler([conta()]);
  assert.deepEqual([l["Mês"], l["Vencimento"], l["Leitura atual"], l["Unidade"], l["Casa"]], ["11/2026", "20/11/2026", "04/11/2026", "101", "Com as placas"]);
  assert.deepEqual([l["Valor da conta (R$)"], l["Sem o solar (R$)"], l["Créditos usados (kWh)"], l["Tarifa (R$/kWh)"]], ["1234,50", "1324,50", "150,25", "0,123456"]);
  assert.deepEqual([l["Consumo (kWh)"], l["Créditos guardados (kWh)"], l["Geração das placas (kWh)"]], ["200", "0", ""]);
});

test("as parcelas somam o valor da conta, também com cobrança desconhecida e conta sem crédito", () => {
  const nomes = ["Energia puxada da rede", "Desconto dos créditos", "Taxa pelo uso dos fios", "Iluminação pública", "Bandeira tarifária", "Juros e multa", "Outras cobranças"];
  for (const l of ler([conta(), conta({ outros_rs: 7.35 }), conta({ credito_rs: 0, ajuste_gd_rs: 0, compensado_kwh: 0, economia_rs: 0 }), conta({ outros_rs: undefined })])) {
    const soma = nomes.reduce((t, n) => t + numero(l[`${n} (R$)`]), 0);
    assert.ok(Math.abs(soma - 1234.5) < 0.005, String(soma));
  }
  assert.equal(ler([conta({ outros_rs: 7.35 })])[0]["Outras cobranças (R$)"], "7,35");
});

test("da mais antiga à mais nova, uma linha por conta", () => {
  const l = ler([conta({ referencia: "2026-12" }), conta({ uc: "202", papel: "recebedora", cidade: "Cidade B" }), conta()]);
  assert.deepEqual(l.map((x) => `${x["Mês"]} ${x["Cidade"]}`), ["11/2026 Cidade A", "11/2026 Cidade B", "12/2026 Cidade A"]);
  assert.deepEqual(ler([]), []);
});

test("conta de ruído do computador não vira número comprido", () => {
  assert.equal(ler([conta({ sobra_kwh: 0.1 + 0.2, economia_rs: 0.1 + 0.2 })])[0]["Sobra para a outra casa (kWh)"], "0,3");
  assert.equal(ler([conta({ recebido_kwh: -1e-9 })])[0]["Créditos recebidos (kWh)"], "0");
});

test("texto com ponto e vírgula ou aspas fica na mesma célula, e texto não vira fórmula", () => {
  assert.ok(csvDasContas({ faturas: [conta({ cidade: 'Vila "Nova"; Sul' })] }).includes(';"Vila ""Nova""; Sul";'));
  assert.ok(csvDasContas({ faturas: [conta({ cidade: "=1+1" })] }).includes(";'=1+1;"));
  assert.ok(csvDasContas({ faturas: [conta({ cidade: "-cmd" })] }).includes(";'-cmd;"));
  assert.equal(ler([conta({ economia_rs: -5 })])[0]["Economia (R$)"], "-5,00", "número negativo continua número");
});

// ─── A gravação na pasta escolhida ───────────────────────────────────────────

beforeEach(() => {
  limpar();
  Directory.pickDirectoryAsync = async () => new Directory("content://pastas/tree/primary:Documents/Energia");
  Object.defineProperty(Directory.prototype, "name", { get() { return this.uri.split("/").at(-1); }, configurable: true });
  Directory.prototype.createFile = function (nome, tipo) { falso.tipo = tipo; const f = new File(this, nome); f.writeSync(""); return f; };
  File.prototype.write = async function (t) { this.writeSync(t); };
});

test("grava na pasta escolhida e diz o nome do arquivo e da pasta", async () => {
  const r = await guardarCsv({ faturas: [conta()] });
  assert.match(r.nome, /^contas-de-luz-\d{4}-\d{2}-\d{2}\.csv$/);
  assert.equal(r.pasta, "Energia");
  Directory.pickDirectoryAsync = async () => new Directory("content://pastas/tree/primary:Documents");
  assert.equal((await guardarCsv({ faturas: [] })).pasta, "Documents", "sem o prefixo do Android");
  assert.equal(falso.tipo, "text/csv");
  assert.equal(falso.arquivos.get(`content://pastas/tree/primary:Documents/Energia/${r.nome}`), csvDasContas({ faturas: [conta()] }));
});

test("desistir não é erro; qualquer outra falha é", async () => {
  Directory.pickDirectoryAsync = async () => { throw Object.assign(new Error("The file picker was cancelled by the user"), { code: "ERR_PICKER_CANCELLED" }); };
  assert.equal(await guardarCsv({ faturas: [conta()] }), null);
  Directory.pickDirectoryAsync = async () => { throw new Error("quebrou"); };
  await assert.rejects(guardarCsv({ faturas: [conta()] }), /quebrou/);
});

test("se a gravação falha no meio, não deixa um arquivo vazio na pasta", async () => {
  File.prototype.write = async () => { throw new Error("sem espaço"); };
  await assert.rejects(guardarCsv({ faturas: [conta()] }), /sem espaço/);
  assert.equal(falso.arquivos.size, 0);
});
