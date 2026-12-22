// O envio das contas em PDF e os pedidos de avisos: o que sai do telefone.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

import { falso, json, limpar, respirar, src } from "./apoio.mjs";

const { api, Falhou, TAMANHO_MAX_PDF } = await src("api");
const LIDA = { salva: true, nova: true, unidade_nova: false, uc: "1", cidade: "Cidade", papel: "geradora", referencia: "2026-11", avisos: [] };

/** Imita o File do expo-file-system no formulário: o conteúdo só é lido na hora do envio. */
const pdf = () => Object.assign(new Blob(["%PDF"]), { name: "conta.pdf", bytes: async () => new Uint8Array(4) });
const grande = () => { const f = pdf(); Object.defineProperty(f, "size", { value: TAMANHO_MAX_PDF + 1 }); return f; };
const campos = (p) => Object.fromEntries([...p.corpo.entries()].map(([k, v]) => [k, typeof v === "string" ? v : "arquivo"]));
const envios = () => falso.pedidos.filter((p) => p.metodo === "POST" && p.url.endsWith("/faturas"));

beforeEach(() => { mock.timers.reset(); limpar(); falso.cofre.set("sessao-cookie", "sessao=boa"); });

test("ler manda salvar=false; salvar manda só o arquivo; a senha vai no formulário", async () => {
  falso.rede = async () => json(LIDA);
  await api.lerFatura(pdf());
  await api.salvarFatura(pdf(), "123");
  const [ler, salvar] = envios();
  assert.deepEqual(campos(ler), { arquivo: "arquivo", salvar: "false" });
  assert.deepEqual(campos(salvar), { arquivo: "arquivo", senha: "123" });
  assert.equal(ler.headers["content-type"], undefined, "o tipo com a divisa do formulário é o fetch que põe");
  assert.ok(!salvar.url.includes("123"));
});

test("sessão vencida no meio do envio: entra de novo e manda um formulário novo", async () => {
  falso.cofre.set("credenciais", JSON.stringify({ login: "ana", pin: "000000" }));
  falso.rede = async (url, i) => (url.endsWith("/login") ? json({ ok: true }, 200, { "set-cookie": "sessao=nova; Path=/" })
    : url.endsWith("/acesso") ? json({}, 404) : i.headers.cookie === "sessao=nova" ? json(LIDA) : json({ detail: "Entre." }, 401));
  assert.equal((await api.salvarFatura(pdf())).nova, true);
  const [um, dois] = envios();
  assert.notEqual(um.corpo, dois.corpo);
  assert.deepEqual(campos(dois), { arquivo: "arquivo" });
});

test("salvar não repete sozinho quando a rede cai; ler repete", async () => {
  await assert.rejects(api.salvarFatura(pdf()), (e) => e.status === 0);
  assert.equal(envios().length, 1);
  await assert.rejects(api.lerFatura(pdf()), (e) => e.status === 0);
  assert.equal(envios().length, 3);
});

test("o envio espera 90 s e não repete depois de estourar o prazo", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  falso.rede = (url) => (url.endsWith("/faturas") ? new Promise(() => {}) : Promise.reject(new TypeError("fora")));
  let fim = null;
  api.lerFatura(pdf()).catch((e) => { fim = e; });
  await respirar();
  mock.timers.tick(89_000);
  await respirar();
  assert.equal(fim, null);
  mock.timers.tick(1_500);
  await respirar();
  assert.match(fim.message, /demorou/);
  assert.equal(envios().length, 1);
});

test("conexão que morreu calada: o que só lê desiste em 6 s e tenta de novo; quem é lento mesmo ainda tem 20 s", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const leituras = () => falso.pedidos.filter((p) => p.url.endsWith("/usina")).length;
  let segunda = () => json({ placas: 17 });
  falso.rede = async (url) => (!url.endsWith("/usina") ? json({}, 404) : leituras() === 1 ? new Promise(() => {}) : segunda());
  let dados = null;
  api.usina().then((d) => { dados = d; });
  await respirar(); mock.timers.tick(5_900); await respirar();
  assert.equal(leituras(), 1);
  mock.timers.tick(200); await respirar();
  assert.deepEqual([leituras(), dados], [2, { placas: 17 }]);

  limpar(); falso.cofre.set("sessao-cookie", "sessao=boa");
  let responder; segunda = () => new Promise((r) => { responder = r; });
  falso.rede = async (url) => (!url.endsWith("/usina") ? json({}, 404) : leituras() === 1 ? new Promise(() => {}) : segunda());
  dados = null;
  api.usina().then((d) => { dados = d; });
  await respirar(); mock.timers.tick(6_100); await respirar(); mock.timers.tick(18_000); await respirar();
  responder(json({ placas: 21 })); await respirar();
  assert.deepEqual(dados, { placas: 21 });
});

test("a frase e o código do servidor chegam inteiros à tela", async () => {
  falso.rede = async () => json({ detail: "O arquivo está protegido por senha." }, 423);
  await assert.rejects(api.lerFatura(pdf()), (e) => e instanceof Falhou && e.status === 423 && e.message === "O arquivo está protegido por senha.");
});

test("arquivo grande demais ou que não abre nem sai do telefone", async () => {
  falso.rede = async () => json(LIDA);
  await assert.rejects(api.lerFatura(grande()), (e) => e.status === 413);
  await assert.rejects(api.lerFatura({ ...pdf(), size: 4, bytes: async () => { throw new Error("nuvem"); } }), (e) => e.status === 422);
  assert.equal(envios().length, 0);
});

test("excluir uma conta", async () => {
  falso.rede = async () => json({ ok: true });
  await api.excluirFatura("12/3", "2026-11");
  assert.deepEqual([falso.pedidos[0].metodo, falso.pedidos[0].url], ["DELETE", "https://servidor.teste/api/solar/faturas/12%2F3/2026-11"]);
});

test("avisos depois de um id: em ordem, e certo também com o servidor antigo", async () => {
  const a = (id) => ({ id, alert_id: "x" });
  falso.rede = async () => json({ alertas: [a(6), a(7)], total_nao_lidos: 1, banco_id: "b", maior_id: 7 });
  const r = await api.avisosDepoisDe(5);
  assert.match(falso.pedidos[0].url, /depois_de=5/);
  assert.deepEqual([r.banco_id, r.maior_id, r.alertas.map((x) => x.id)], ["b", 7, [6, 7]]);
  falso.rede = async () => json({ alertas: [a(9), a(7), a(5), a(2)], total_nao_lidos: 0 }); // ignora o parâmetro e vem do mais novo ao mais velho
  const v = await api.avisosDepoisDe(5);
  assert.deepEqual([v.banco_id, v.maior_id, v.alertas.map((x) => x.id)], ["", 9, [7, 9]]);
});

test("avisos por id vão de 50 em 50, e sem ids não há pedido", async () => {
  falso.rede = async (url) => json({ alertas: new URL(url).searchParams.get("ids").split(",").map((id) => ({ id: Number(id) })), total_nao_lidos: 0 });
  assert.deepEqual(await api.avisosPorIds([]), []);
  assert.equal(falso.pedidos.length, 0);
  assert.equal((await api.avisosPorIds(Array.from({ length: 120 }, (_, i) => i + 1))).length, 120);
  assert.equal(falso.pedidos.length, 3);
});
