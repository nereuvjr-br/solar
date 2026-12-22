// O sol de hoje: a resposta do servidor, a última guardada e a reserva sem nenhuma.
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

import { falso, json, limpar, src } from "./apoio.mjs";

const { buscarSol, deDia, janelaDoSol, solFirme, solSalvo } = await src("sol");
const as = (h, m = 0, dia = 19) => new Date(2026, 11, dia, h, m);
const SOL = { dia: "2026-12-19", nascer: "05:10", por: "18:20", firme_das: "06:10", firme_ate: "17:35", latitude: 0, longitude: 0 };
let relogio = 0;

beforeEach(() => { limpar(); falso.cofre.set("sessao-cookie", "x"); relogio++; });
afterEach(() => mock.timers.reset());
const agora = (d) => mock.timers.enable({ apis: ["Date"], now: d });

test("sem resposta nenhuma: os horários fixos, marcados como aproximados", () => {
  const j = janelaDoSol(null);
  assert.deepEqual([j.firmeDas, j.firmeAte, j.certa], [6, 17.5, false]);
  assert.equal(janelaDoSol({ ...SOL, nascer: "" }).certa, false, "resposta estranha vale como nenhuma");
  assert.equal(janelaDoSol({ ...SOL, por: "04:00" }).certa, false);
});

test("a janela estreita (telas) e a larga (notificações)", () => {
  const j = janelaDoSol(SOL);
  assert.equal(j.certa, true);
  assert.deepEqual([as(6, 9), as(6, 10), as(17, 34), as(17, 35)].map((d) => solFirme(j, d)), [false, true, true, false]);
  assert.deepEqual([as(5, 9), as(5, 10), as(18, 19), as(18, 20)].map((d) => deDia(j, d)), [false, true, true, false]);
  assert.deepEqual([as(4, 45), as(18, 45)].map((d) => deDia(j, d, 30)), [true, true]);
  assert.equal(deDia(j, as(5, 30), -30), false);
});

test("pergunta uma vez por dia; no outro dia sem rede usa a última e não insiste antes de 10 min", async () => {
  agora(as(8));
  falso.rede = async () => json(SOL);
  assert.deepEqual(await buscarSol(), SOL);
  await buscarSol();
  assert.equal(falso.pedidos.length, 1);
  mock.timers.setTime(as(8, 0, 20).getTime());
  falso.rede = async () => { throw new TypeError("sem rede"); };
  assert.deepEqual(await buscarSol(), SOL);
  const feitos = falso.pedidos.length;
  assert.deepEqual(await buscarSol(), SOL);
  assert.equal(falso.pedidos.length, feitos);
  mock.timers.setTime(as(8, 11, 20).getTime());
  falso.rede = async () => json({ ...SOL, dia: "2026-12-20", nascer: "05:11" });
  assert.equal((await buscarSol()).nascer, "05:11");
  assert.equal(solSalvo().nascer, "05:11");
});

test("servidor antigo, sem a rota: não quebra", async () => {
  agora(new Date(2027, 0, 5));
  falso.rede = async () => json({ detail: "Not Found" }, 404);
  assert.equal(await buscarSol(), null);
  assert.equal(solSalvo(), null);
});
