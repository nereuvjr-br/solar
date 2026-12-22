// Os ganchos de dados: troca de período, resposta atrasada, cópia guardada, a idade da leitura e a conexão ao vivo.
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

import { falso, json, limpar, mudarEstado, respirar, src } from "./apoio.mjs";

const { montar } = await import("react");
const { Falhou, api } = await src("api");
const { useDados, useLeitura, juntar } = await src("dados");
const { apagarCopias, guardarCopia, lerCopia } = await src("cache");

const MEIO_DIA = new Date(2026, 11, 19, 12, 0, 0).getTime();
let abertos = [];
const abrir = (f) => { const c = montar(f); abertos.push(c); return c; };
/** Uma busca que só responde quando o teste manda */
const manual = () => { const p = []; const f = () => new Promise((ok, nao) => p.push({ ok, nao })); return { f, p }; };
const passar = async (ms) => { mock.timers.tick(ms); await respirar(); };

beforeEach(() => { limpar(); falso.cofre.set("sessao-cookie", "sessao=boa"); mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: MEIO_DIA }); });
afterEach(() => { abertos.forEach((c) => c.fechar()); abertos = []; mock.timers.reset(); });

test("trocar de período limpa os dados na hora, busca de novo e ignora a resposta atrasada", async () => {
  const sete = manual(), trinta = manual();
  const c = abrir(() => useDados(sete.f, 0, "diario-7"));
  c.trocar(() => useDados(trinta.f, 0, "diario-30"));
  await respirar();
  assert.equal(c.valor.carregando, true);
  trinta.p[0].ok("30 dias");
  await respirar();
  sete.p[0].ok("7 dias"); // chegou depois
  await respirar();
  assert.equal(c.valor.dados, "30 dias");
  c.trocar(() => useDados(sete.f, 0, "diario-7"));
  assert.equal(c.valor.dados, null, "nem por um instante os dados de um período com o nome do outro");
  assert.equal(lerCopia("diario-7"), null, "a atrasada também não é guardada");
});

test("na mesma chave, a resposta mais velha não passa por cima da mais nova", async () => {
  const b = manual();
  const c = abrir(() => useDados(b.f, 0, "usina"));
  void c.valor.recarregar();
  await respirar();
  b.p[1].ok("nova");
  await respirar();
  b.p[0].ok("velha");
  await respirar();
  assert.equal(c.valor.dados, "nova");
  b.p.length = 0;
});

test("falhou sem ter dados: mostra a cópia com a hora e o motivo", async () => {
  guardarCopia("usina", { kwp: 9 });
  mock.timers.setTime(MEIO_DIA + 65 * 60_000);
  const c = abrir(() => useDados(async () => { throw new Falhou(0, "Sem conexão."); }, 0, "usina"));
  await respirar();
  assert.deepEqual([c.valor.dados, c.valor.quando, c.valor.erro, c.valor.carregando], [{ kwp: 9 }, "hoje às 12:00", "Sem conexão.", false]);
});

test("falhou depois de ter dados: ficam os da tela, com a hora deles; quando volta, a marca some", async () => {
  let ok = true;
  const c = abrir(() => useDados(async () => { if (ok) return "bom"; throw new Falhou(0, "x"); }, 60_000, "faturas"));
  await respirar();
  assert.deepEqual([c.valor.dados, c.valor.quando], ["bom", null]);
  ok = false;
  await passar(60_000);
  assert.deepEqual([c.valor.dados, c.valor.quando, c.valor.erro], ["bom", "hoje às 12:00", "x"]);
  ok = true;
  await passar(60_000);
  assert.deepEqual([c.valor.quando, c.valor.erro], [null, null]);
});

test("servidor lento: a cópia aparece em 4 s, e a resposta entra no lugar", async () => {
  guardarCopia("usina", "de ontem");
  const b = manual();
  const c = abrir(() => useDados(b.f, 0, "usina"));
  await passar(3900);
  assert.equal(c.valor.dados, null);
  await passar(200);
  assert.deepEqual([c.valor.dados, c.valor.quando, c.valor.carregando], ["de ontem", "hoje às 12:00", true]);
  b.p[0].ok("de agora");
  await respirar();
  assert.deepEqual([c.valor.dados, c.valor.quando, c.valor.carregando], ["de agora", null, false]);
});

test("sem chave, ou com guardar = false, nada fica no telefone; Sair apaga as cópias", async () => {
  abrir(() => useDados(async () => "a"));
  abrir(() => useDados(async () => "b", 0, "logs-senha", false));
  await respirar();
  assert.equal(falso.arquivos.size, 0);
  abrir(() => useDados(async () => "c", 0, "usina"));
  await respirar();
  assert.equal(lerCopia("usina").dados, "c");
  apagarCopias();
  assert.equal(lerCopia("usina"), null);
});

test("carregando acompanha o puxar para atualizar, não a busca automática", async () => {
  const b = manual();
  const c = abrir(() => useDados(b.f, 1000, "usina"));
  b.p[0].ok(1);
  await respirar();
  await passar(1000);
  assert.deepEqual([b.p.length, c.valor.carregando], [2, false]);
  void c.valor.recarregar();
  await respirar();
  assert.equal(c.valor.carregando, true);
  b.p[2].ok(2);
  await respirar();
  assert.equal(c.valor.carregando, false);
});

test("a tela que fechou não busca nem guarda mais nada", async () => {
  const b = manual();
  const c = abrir(() => useDados(b.f, 1000, "usina"));
  const { recarregar } = c.valor;
  c.fechar();
  b.p[0].ok("tarde");
  await recarregar();
  await passar(5000);
  assert.equal(b.p.length, 1);
  assert.equal(lerCopia("usina"), null);
});

test("quando a rede volta, busca de novo só o que tinha falhado", async () => {
  let vezes = 0;
  const c = abrir(() => useDados(() => { vezes++; return api.faturas(); }, 0, "faturas"));
  await passar(5000);
  assert.ok(c.valor.erro);
  assert.equal(vezes, 1);
  falso.rede = async () => json({ faturas: [] });
  await api.ping(); // qualquer resposta mostra que a rede voltou
  await respirar();
  assert.equal(vezes, 2);
  assert.equal(c.valor.erro, null);
});

const L = (hora, extra = {}) => ({ id: 1, timestamp: `2026-12-19 ${hora}`, p_ativa_total: 100, ...extra });
test("juntar: a leitura envelhece sem resposta nova, e a do tempo real conta a própria idade", () => {
  assert.equal(juntar(null, null, null), null);
  assert.equal(juntar(null, L("12:00:00", { delta_s: 5 }), 0, 60_000).delta_s, 65);
  assert.equal(juntar(null, L("12:00:00", { delta_s: 5 }), 0, 600_000).online, false);
  const viva = juntar(L("12:00:24", { p_ativa_total: 200 }), L("12:00:00", { delta_s: 5 }), 0, 25_000);
  assert.deepEqual([viva.p_ativa_total, viva.delta_s], [200, 6]);
  assert.equal(juntar(L("11:59:00", { p_ativa_total: 200 }), L("12:00:00", { delta_s: 5 }), 0, 0).p_ativa_total, 100, "a do tempo real mais velha não vale");
  assert.equal(juntar(L("12:00:00"), null, null, MEIO_DIA + 30_000).delta_s, 30);
});

test("useLeitura sem rede: a última leitura conhecida, com a hora, e nunca como se fosse de agora", async () => {
  falso.rede = async () => json(L("12:00:00", { delta_s: 2 }));
  const c = abrir(useLeitura);
  await respirar();
  assert.deepEqual([c.valor.d.delta_s, c.valor.quando, c.valor.erro], [2, null, null]);
  falso.rede = async () => { throw new TypeError("sem rede"); };
  for (let i = 0; i < 20; i++) await passar(60_000);
  assert.ok(c.valor.d.delta_s >= 1200);
  assert.deepEqual([c.valor.quando, c.valor.carregando], ["hoje às 12:00", false]);
  assert.ok(c.valor.erro);
  falso.rede = async () => json(L("12:20:00", { delta_s: 1 }));
  await c.valor.recarregar();
  await respirar();
  assert.deepEqual([c.valor.d.delta_s, c.valor.quando, c.valor.erro], [1, null, null]);
});

test("conexão ao vivo: fechar a tela enquanto lia o cofre não deixa conexão sobrando", async () => {
  falso.rede = async () => json(L("12:00:00", { delta_s: 2 }));
  const c = abrir(useLeitura);
  c.fechar(); // antes de o cofre responder
  await respirar();
  assert.equal(falso.sockets.length, 0);
});

test("conexão ao vivo: duas aberturas juntas deixam uma só, e em segundo plano nenhuma", async () => {
  falso.rede = async () => json(L("12:00:00", { delta_s: 2 }));
  const c = abrir(useLeitura);
  mudarEstado("active");
  mudarEstado("active");
  await respirar();
  assert.equal(falso.sockets.filter((s) => !s.fechado).length, 1);
  assert.deepEqual(falso.sockets.at(-1).headers, { Cookie: "sessao=boa" });
  falso.sockets.at(-1).onopen();
  await respirar();
  assert.equal(c.valor.conexao, "ao vivo");
  falso.sockets.at(-1).onmessage({ data: JSON.stringify({ type: "telemetry", payload: L("12:00:10", { p_ativa_total: 900 }) }) });
  await respirar();
  assert.equal(c.valor.d.p_ativa_total, 900);
  mudarEstado("active");
  mudarEstado("background");
  await respirar();
  assert.equal(falso.sockets.filter((s) => !s.fechado).length, 0);
});

test("conexão ao vivo que morreu calada é refeita quando a API para de responder", async () => {
  falso.rede = async () => json(L("12:00:00", { delta_s: 2 }));
  const c = abrir(useLeitura);
  await respirar();
  falso.sockets[0].onopen();
  falso.rede = async () => { throw new TypeError("sem rede"); };
  await passar(31_000);
  assert.equal(falso.sockets[0].fechado, true);
  assert.notEqual(c.valor.conexao, "ao vivo");
});
