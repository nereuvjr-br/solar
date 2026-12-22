// As contas por trás das telas: números, datas, eixos dos gráficos, geração por mês e o tempo. Todos os números são inventados.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ceu, dataBR, diaCurto, diaDaSemana, efeitoDoTempo, escala, hojeISO, horaDosMinutos, intervaloMaximo, lerTempo, maisPerto, mesCurto, num, porMesGeracao,
  reais, semanasDoMes, somarDias, somarMeses, trechos, versaoMaior,
} from "../src/formato.ts";

test("números em português, sem inventar valor quando não há", () => {
  assert.deepEqual([num(1234567.891, 2), num(-1234), num(999), num(0.05, 1), num(-0.4), num(-0.4, 1)], ["1.234.567,89", "-1.234", "999", "0,1", "0", "-0,4"]);
  assert.deepEqual([num(null), num(undefined), num(NaN), num(Infinity), reais(null)], ["–", "–", "–", "–", "–"]);
  assert.equal(reais(1234.5), "R$ 1.234,50");
  assert.ok(versaoMaior("1.2.10", "1.2.9") && !versaoMaior("2.0.0", "2.0") && !versaoMaior("1.9", "2.0"));
});

test("datas: passam de mês e de ano, e o ano bissexto conta", () => {
  assert.deepEqual([dataBR("2026-12-19 14:32:00"), diaCurto("2026-12-19"), mesCurto("2026-12"), diaDaSemana("2026-12-19")], ["19/12/2026", "19/12", "Dez/26", "sábado"]);
  assert.deepEqual([somarDias("2026-12-31", 1), somarDias("2027-01-01", -1), somarDias("2028-02-28", 1), somarDias("2026-03-01", -30)], ["2027-01-01", "2026-12-31", "2028-02-29", "2026-01-30"]);
  assert.deepEqual([somarMeses("2026-12", 1), somarMeses("2027-01", -1), somarMeses("2026-03", -14)], ["2027-01", "2026-12", "2025-01"]);
  assert.match(hojeISO(), /^\d{4}-\d\d-\d\d$/);
  assert.deepEqual([horaDosMinutos(0), horaDosMinutos(605.9), horaDosMinutos(1079)], ["00:00", "10:05", "17:59"]);
});

test("calendário: todos os dias do mês, cada um na coluna do seu dia da semana", () => {
  for (const [ref, total] of [["2026-12", 31], ["2026-02", 28], ["2028-02", 29], ["2026-11", 30], ["2026-08", 31]]) {
    const semanas = semanasDoMes(ref);
    assert.deepEqual(semanas.flat().filter(Boolean), Array.from({ length: total }, (_, i) => `${ref}-${String(i + 1).padStart(2, "0")}`), ref);
    for (const s of semanas) {
      assert.equal(s.length, 7);
      assert.ok(s.some(Boolean), "semana sem nenhum dia");
      s.forEach((d, i) => { if (d) assert.equal(new Date(`${d}T12:00:00`).getDay(), i, d); });
    }
  }
});

test("falta de leitura: a linha é cortada só onde o espaço foge do normal", () => {
  const xs = [0, 1, 2, 3, 30, 31, 32, 90];
  const max = intervaloMaximo(xs, 5);
  assert.equal(max, 5);
  assert.deepEqual(trechos(xs, max), [[0, 3], [4, 6], [7, 7]]);
  // período longo: o servidor manda uma leitura a cada 20 min, e isso não é falta
  const longe = Array.from({ length: 30 }, (_, i) => i * 20);
  assert.deepEqual(trechos(longe, intervaloMaximo(longe, 5)), [[0, 29]]);
  assert.deepEqual(trechos([], 5), []);
  assert.equal(intervaloMaximo([7], 5), 5);
});

test("o toque acha a leitura mais perto", () => {
  const xs = [0, 10, 20, 100];
  assert.deepEqual([-50, 0, 4, 6, 14, 59, 61, 500].map((x) => maisPerto(xs, x)), [0, 0, 0, 1, 1, 2, 3, 3]);
  assert.deepEqual([maisPerto([], 3), maisPerto([5], 99)], [-1, 0]);
});

test("eixo: números redondos que cabem os valores, inclusive valor parado e negativo", () => {
  assert.deepEqual(escala(0, 7274), { lo: 0, hi: 8000, marcas: [0, 2000, 4000, 6000, 8000], casas: 0 });
  assert.deepEqual(escala(59.96, 60.04), { lo: 59.96, hi: 60.04, marcas: [59.96, 59.98, 60, 60.02, 60.04], casas: 2 });
  for (const [a, b] of [[0, 0], [226, 226], [-3, 12], [0.001, 0.0042], [0, 26.0001], [345, 352.7], [0, 1e6]]) {
    const { lo, hi, marcas, casas } = escala(a, b);
    assert.ok(lo <= a + 1e-6 && hi >= b - 1e-6 && hi > lo, `${a} a ${b}: ${lo} a ${hi}`);
    assert.ok(marcas.length >= 2 && marcas.length <= 7, `${a} a ${b}: ${marcas.length} linhas`);
    assert.equal(new Set(marcas.map((m) => num(m, casas))).size, marcas.length, `${a} a ${b}: dois números iguais no eixo`);
  }
});

const dia = (ref, d, kwh) => ({ dia: `${ref}-${String(d).padStart(2, "0")}`, kwh });
const seguidos = (ref, de, ate, kwh) => Array.from({ length: ate - de + 1 }, (_, i) => dia(ref, de + i, kwh));

test("geração por mês: o mês em curso é comparado com o mesmo número de dias, sem o dia de hoje", () => {
  const l = [...seguidos("2026-11", 1, 30, 40), ...seguidos("2026-12", 1, 9, 44), dia("2026-12", 10, 5)];
  const [dez, nov] = porMesGeracao(l, 50, "2026-12-10");
  assert.deepEqual([dez.ref, dez.dias, dez.kwh, dez.previsto, dez.emCurso], ["2026-12", 9, 396, 450, true]);
  assert.equal(dez.anterior.dias, 9);
  assert.ok(Math.abs(dez.anterior.pct - 10) < 1e-9); // 9 dias de 44 contra 9 de 40, e não contra os 30
  assert.deepEqual([nov.dias, nov.kwh, nov.previsto, nov.emCurso, nov.anterior], [30, 1200, 1500, false, null]);
});

test("geração por mês: dia sem medição não entra em nenhum dos dois lados", () => {
  const l = [...seguidos("2026-10", 20, 31, 30), ...seguidos("2026-11", 1, 25, 60)];
  const [nov, out] = porMesGeracao(l, null, "2026-12-01");
  assert.deepEqual([nov.anterior.dias, Math.round(nov.anterior.pct)], [6, 100]); // só do dia 20 ao 25 há medição nos dois meses
  assert.deepEqual([out.dias, nov.previsto], [12, null]);
  assert.deepEqual(porMesGeracao([...seguidos("2026-10", 1, 5, 30), ...seguidos("2026-11", 10, 12, 30)], 50, "2026-12-01")[0].anterior, null); // nenhum dia em comum
  assert.deepEqual(porMesGeracao([...seguidos("2026-09", 1, 5, 30), ...seguidos("2026-11", 1, 5, 30)], 50, "2026-12-01")[0].anterior, null); // um mês inteiro sem medir no meio
  assert.deepEqual(porMesGeracao([...seguidos("2026-10", 1, 2, 0), ...seguidos("2026-11", 1, 2, 30)], 50, "2026-12-01")[0].anterior, null); // mês anterior zerado: não há porcentagem
  assert.deepEqual(porMesGeracao([dia("2026-12", 1, 9)], 50, "2026-12-01"), []);
  assert.deepEqual(porMesGeracao([], 50, "2026-12-01"), []);
});

const resposta = (x = {}) => ({
  current: { time: "2026-12-19T14:30", temperature_2m: 30.6, cloud_cover: 12, weather_code: 0, is_day: 1, ...x },
  hourly: {
    time: Array.from({ length: 48 }, (_, i) => `2026-12-${19 + Math.floor(i / 24)}T${String(i % 24).padStart(2, "0")}:00`),
    temperature_2m: Array.from({ length: 48 }, (_, i) => i), weather_code: Array.from({ length: 48 }, () => 3),
  },
});

test("tempo: agora e as próximas 6 horas, também na virada do dia", () => {
  const t = lerTempo(resposta());
  assert.deepEqual([t.temperatura, t.nuvens, t.codigo, t.dia], [30.6, 12, 0, true]);
  assert.deepEqual(t.horas.map((h) => h.hora), ["15h", "16h", "17h", "18h", "19h", "20h"]);
  assert.deepEqual(lerTempo(resposta({ time: "2026-12-19T21:15" })).horas.map((h) => h.hora), ["22h", "23h", "0h", "1h", "2h", "3h"]);
});

test("tempo: resposta estranha esconde o cartão em vez de quebrar a tela", () => {
  for (const c of [null, undefined, {}, "erro", { error: true, reason: "limite" }, { current: null }, resposta({ temperature_2m: null }), resposta({ is_day: undefined }), resposta({ time: 5 })]) assert.equal(lerTempo(c), null);
  assert.deepEqual(lerTempo({ current: resposta().current }).horas, []); // só a previsão faltou: o agora ainda serve
  assert.deepEqual(lerTempo({ ...resposta(), hourly: { time: ["2026-12-19T15:00"] } }).horas, []);
});

test("tempo: desenho e efeito na geração", () => {
  assert.deepEqual([0, 2, 3, 48, 55, 63, 65, 77, 81, 82, 99].map((c) => ceu(c).nome), [
    "céu limpo", "parcialmente nublado", "nublado", "nevoeiro", "chuvisco", "chuva", "chuva forte", "neve", "pancadas de chuva", "pancadas de chuva fortes", "trovoada",
  ]);
  assert.deepEqual([ceu(0, false).icone, ceu(0).icone, ceu(63, false).icone], ["🌙", "☀️", "🌧️"]);
  const efeito = (x) => efeitoDoTempo(lerTempo(resposta(x)));
  assert.match(efeito({ is_day: 0, weather_code: 95 }), /noite/);
  assert.match(efeito({ weather_code: 61, cloud_cover: 10 }), /chuva/);
  assert.match(efeito({ cloud_cover: 10 }), /ótimo/);
  assert.match(efeito({ weather_code: 3, cloud_cover: 100 }), /fechado/);
});
