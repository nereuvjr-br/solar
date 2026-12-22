// As contas por mês. Todos os números são inventados.
import assert from "node:assert/strict";
import { test } from "node:test";

import { casasDoMes, composicao, energiaCheia, mesLongo, porMes, vencimentos } from "../src/faturas.ts";

const A = { uc: "A", papel: "geradora", cidade: "Cidade A" }, B = { uc: "B", papel: "recebedora", cidade: "Cidade B" }, C = { uc: "C", papel: "recebedora", cidade: "Cidade C" };
const f = (u, referencia, x = {}) => ({
  ...u, referencia, vencimento: `${referencia}-20`, valor_total: 100, consumo_kwh: 200, compensado_kwh: 150, injetado_kwh: u === A ? 300 : null, credito_rs: 120,
  ajuste_gd_rs: 30, cip_rs: 15, bandeira_rs: 4, encargos_rs: 1, pago_cheio_kwh: 50, economia_rs: 90, ...x,
});
const mes = (r, ref) => porMes(r).find((m) => m.ref === ref);

test("soma as casas do mês, do mais recente ao mais antigo", () => {
  const r = { unidades: [A, B], faturas: [f(A, "2026-10"), f(B, "2026-10"), f(A, "2026-11"), f(B, "2026-11")] };
  assert.deepEqual(porMes(r).map((m) => m.ref), ["2026-11", "2026-10"]);
  const m = mes(r, "2026-11");
  assert.deepEqual([m.completo, m.pago, m.economia, m.semSolar, m.consumo, m.injetado, m.semCredito], [true, 200, 180, 380, 400, 300, 100]);
});

test("uma terceira casa só é exigida a partir da primeira conta dela", () => {
  const r = { unidades: [A, B, C], faturas: [f(A, "2026-10"), f(B, "2026-10"), f(A, "2026-11"), f(B, "2026-11"), f(C, "2026-11"), f(A, "2026-12"), f(B, "2026-12")] };
  assert.equal(mes(r, "2026-10").completo, true);
  assert.equal(mes(r, "2026-11").completo, true);
  assert.equal(mes(r, "2026-12").completo, false);
  assert.deepEqual(mes(r, "2026-12").faltam.map((u) => u.cidade), ["Cidade C"]);
});

test("a conta que ainda não chegou deixa o mês incompleto; com 2 meses sem conta a casa deixa de ser exigida", () => {
  const r = { unidades: [A, B], faturas: [f(A, "2025-11"), f(B, "2025-11"), f(A, "2025-12"), f(A, "2026-01"), f(A, "2026-02")] };
  assert.deepEqual(["2025-11", "2025-12", "2026-01", "2026-02"].map((x) => mes(r, x).completo), [true, false, true, true]);
});

test("um buraco no meio continua exigido", () => {
  const r = { unidades: [A, B], faturas: [f(A, "2026-01"), f(B, "2026-01"), f(A, "2026-02"), f(A, "2026-03"), f(A, "2026-04"), f(B, "2026-04")] };
  assert.deepEqual(["2026-02", "2026-03", "2026-04"].map((x) => mes(r, x).completo), [false, false, true]);
  assert.deepEqual(casasDoMes({ unidades: [A], faturas: [] }, "2026-01"), []);
});

test("casas com contas só de meses diferentes, ou nenhuma conta: sem erro", () => {
  const r = { unidades: [A, B], faturas: [f(A, "2026-11"), f(B, "2026-10")] };
  assert.deepEqual(porMes(r).map((m) => m.completo), [false, true]);
  assert.deepEqual(porMes({ unidades: [], faturas: [] }), []);
});

test("as parcelas somam o valor da conta, com e sem cobrança desconhecida", () => {
  for (const x of [f(A, "2026-11"), f(A, "2026-11", { outros_rs: 7.5 }), f(B, "2026-11", { credito_rs: 0, ajuste_gd_rs: 0, bandeira_rs: 0 })]) {
    assert.ok(Math.abs(composicao(x).reduce((t, p) => t + p.valor, 0) - x.valor_total) < 1e-9);
  }
  assert.equal(composicao(f(A, "2026-11")).some((p) => p.nome === "Outras cobranças"), false);
  assert.equal(composicao(f(A, "2026-11", { outros_rs: 7.5 })).at(-1).valor, 7.5);
});

test("vencimentos: só os de hoje em diante, em ordem, com os dias que faltam", () => {
  const l = [f(A, "2026-12"), f(B, "2026-11"), f(B, "2026-12", { vencimento: "2026-12-10" })];
  assert.deepEqual(vencimentos(l, "2026-12-10").map((v) => v.dias), [0, 10]);
  assert.equal(mesLongo("2026-03"), "março de 2026");
});

test("a energia a preço cheio é o consumo vezes a tarifa, com ou sem créditos, bandeira, juros e cobrança desconhecida", () => {
  const conta = (x) => { // 200 kWh a R$ 0,95: o total é montado a partir das parcelas
    const p = { credito_rs: 0, ajuste_gd_rs: 0, cip_rs: 15, bandeira_rs: 0, encargos_rs: 0, outros_rs: 0, ...x };
    return f(A, "2026-11", { ...p, valor_total: 190 - p.credito_rs + p.ajuste_gd_rs + p.cip_rs + p.bandeira_rs + p.encargos_rs + p.outros_rs });
  };
  for (const x of [{}, { credito_rs: 142.5, ajuste_gd_rs: 33 }, { credito_rs: 190, ajuste_gd_rs: 44, bandeira_rs: 6, encargos_rs: 2.5, outros_rs: 9 }]) {
    assert.ok(Math.abs(energiaCheia(conta(x)) - 190) < 1e-9);
  }
  assert.deepEqual(composicao(conta({})).map((p) => p.nome), ["Energia puxada da rede", "Iluminação pública"], "parcela zerada não aparece");
});

test("sem o solar = pago + economia, também quando falta o crédito ou a economia é negativa", () => {
  const r = { unidades: [A, B], faturas: [f(A, "2026-11", { economia_rs: -4 }), f(B, "2026-11", { economia_rs: 0, injetado_kwh: null })] };
  const m = mes(r, "2026-11");
  assert.deepEqual([m.pago, m.economia, m.semSolar, m.injetado], [200, -4, 196, 300]);
});
