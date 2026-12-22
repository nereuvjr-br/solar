// As contas do simulador da tela Usina. Os números das contas de luz são inventados.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { src } from "./apoio.mjs";

const { simulador } = await src("simulador");
const USINA = {
  placas: 17, placa_wp: 605, previsto_mes_kwh: 1337, media_mes_kwh: 1100, placas_max: 21, ganho_ligacao_pct: 3,
  entradas: { amostras: 900, vazia: 2 },
};
const CONTAS = { consumo_medio_mes: 1000, injetado_medio_mes: 900, economia_por_kwh: 0.5 };

test("corrigir a ligação rende 3% sobre o que a usina gera de verdade, e não o previsto no projeto", () => {
  const s = simulador(USINA);
  assert.deepEqual([s.hoje, s.ganhoLigacao], [1100, 33]);
  assert.equal(s.simular(17, true, "").geracao, 1133);
  assert.equal(s.simular(17, false, "").geracao, 1100, "sem mexer em nada, continua igual a hoje");
  assert.equal(s.simular(21, true, "").geracao, 1400);
  assert.equal(s.simular(21, false, "").geracao, 1359);
});

test("o máximo é o da etiqueta do inversor: 21 placas de 605 W em 13 kW", () => {
  const s = simulador(USINA);
  assert.equal(s.maximo, 21);
  assert.deepEqual(s.cenarios, [
    { nome: "Hoje", kwh: 1100 }, { nome: "Só corrigir a ligação", kwh: 1133 }, { nome: "Corrigir + 2 placas", kwh: 1266 },
    { nome: "Corrigir + 3 placas", kwh: 1333 }, { nome: "Corrigir + 4 placas", kwh: 1400 },
  ]);
  assert.deepEqual(simulador({ ...USINA, placas: 20 }).cenarios.map((c) => c.nome), ["Hoje", "Só corrigir a ligação", "Corrigir + 1 placa"]);
  assert.deepEqual(simulador({ ...USINA, placas: 21 }).cenarios.map((c) => c.nome), ["Hoje", "Só corrigir a ligação"]);
  assert.equal(simulador({ ...USINA, placas: 24 }).maximo, 24, "uma usina já acima do limite não pode quebrar o botão");
});

test("com as duas entradas em uso não sobra ligação para corrigir", () => {
  const s = simulador({ ...USINA, entradas: { amostras: 900, vazia: null } });
  assert.deepEqual([s.separadas, s.ganhoPct, s.ganhoLigacao], [true, 0, 0]);
  assert.deepEqual(s.cenarios.map((c) => c.nome), ["Hoje", "Mais 2 placas", "Mais 3 placas", "Mais 4 placas"]);
  assert.equal(s.simular(17, true, "").geracao, 1100);
  assert.equal(simulador({ ...USINA, entradas: { amostras: 0, vazia: null } }).separadas, false, "sem leituras com sol, ninguém sabe");
});

test("só vale dinheiro o que tem consumo para abater", () => {
  const s = simulador(USINA, CONTAS);
  assert.equal(s.necessidade, 1200, "1000 da rede + 200 usados na hora");
  const a = s.simular(17, true, "1.650,00");
  assert.deepEqual([a.saldo, a.ganhoMes, a.meses], [-67, 16.5, 100]);
  assert.equal(s.simular(21, true, "").ganhoMes, 50, "dos 300 kWh a mais, só 100 têm consumo");
  assert.deepEqual([s.simular(17, false, "1000").ganhoMes, s.simular(17, false, "1000").meses], [0, null]);
  assert.deepEqual([simulador(USINA).simular(18, true, "1000").saldo, simulador(USINA).simular(18, true, "1000").ganhoMes], [null, null]);
});

test("o custo é entendido de qualquer jeito que se escreva", () => {
  const s = simulador(USINA, CONTAS), meses = (x) => s.simular(17, true, x).meses; // R$ 16,50 por mês
  for (const x of ["1650", "1.650", "1.650,00", "1650,00", "1650.00", "1,650", "R$ 1.650", "1 650"]) assert.equal(meses(x), 100, x);
  assert.equal(meses("16,5"), 1);
  assert.equal(meses("1.650.000"), 100_000);
  for (const x of ["", "0", "-5", "abc", ".", ",", "-"]) assert.equal(meses(x), null, `"${x}"`);
});

test("uma cópia guardada antes da 2.1.1, sem os campos da etiqueta, não quebra a tela", () => {
  const { placas_max, ganho_ligacao_pct, ...antiga } = USINA;
  assert.deepEqual(simulador(antiga).cenarios, simulador(USINA).cenarios);
  assert.equal(simulador({ ...antiga, media_mes_kwh: null }).hoje, 1337);
});

test("o site usa o mesmo arquivo", () => {
  const ler = (f) => readFileSync(new URL(f, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.equal(ler("../../frontend/src/lib/simulador.ts"), ler("../src/simulador.ts"));
});
