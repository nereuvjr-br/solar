// A sessão: o que apaga o cookie e o PIN guardados, e o que não pode apagar.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { falso, json, limpar, respirar, src } from "./apoio.mjs";

const A = await src("api");
const { api } = A;
const LOGIN = "/api/solar/login";
const relogio = Date.now;
let perdeu, salto = 0;
Date.now = () => relogio() + salto;

/** Um servidor de mentira: a sessão "boa" vale; o PIN certo é "000000". */
function servidor({ pin = "000000", aceita = "sessao=boa", login } = {}) {
  return async (url, init) => {
    if (url.endsWith("/acesso")) { if (url.startsWith("http://casa")) throw new TypeError("fora de casa"); return json({ primeiro_acesso: false }); }
    if (url.endsWith(LOGIN)) {
      if (login) return login();
      return JSON.parse(init.body).senha === pin ? json({ ok: true }, 200, { "set-cookie": "sessao=boa; Path=/; HttpOnly" }) : json({ detail: "Usuário ou PIN incorretos." }, 401);
    }
    if (init.headers.cookie !== aceita) return json({ detail: "Entre no painel." }, 401);
    if (url.endsWith("/eu")) return json({ id: 7, login: "ana", master: true });
    return json({ ok: true, metodo: init.method });
  };
}
const guardado = () => { falso.cofre.set("sessao-cookie", "sessao=velha"); falso.cofre.set("credenciais", JSON.stringify({ login: "ana", pin: "000000" })); };

beforeEach(() => {
  limpar();
  perdeu = [];
  A.aoPerderSessao((m) => perdeu.push(m));
  salto += 3000; // a entrada do teste anterior vale por 2 s
});

test("sessão vencida: entra de novo sozinho e repete o pedido", async () => {
  guardado();
  falso.rede = servidor();
  assert.deepEqual(await A.conferirUsuario(), { id: 7, login: "ana", master: true });
  assert.equal(falso.cofre.get("sessao-cookie"), "sessao=boa");
  assert.deepEqual(perdeu, []);
});

test("PIN recusado: apaga tudo, avisa uma vez e lança SemSessao", async () => {
  guardado();
  falso.arquivos.set("file:///cache/copias", null).set("file:///cache/copias/usina.json", "{}");
  falso.rede = servidor({ pin: "111111" });
  await assert.rejects(api.usina(), A.SemSessao);
  assert.equal(falso.cofre.size, 0);
  assert.equal(falso.arquivos.size, 0, "a cópia dos dados também some");
  assert.equal(perdeu.length, 1);
  assert.equal(await A.temAcesso(), false);
  assert.equal(await A.ultimoUsuario(), null);
});

for (const [nome, login] of [
  ["sem rede", () => { throw new TypeError("sem rede"); }],
  ["muitas tentativas", () => json({ detail: "Muitas tentativas. Espere 5 minutos." }, 429)],
  ["erro do Cloudflare", () => new Response("<html>502</html>", { status: 502 })],
  ["401 de uma página no caminho", () => new Response("<html>login do hotel</html>", { status: 401 })],
]) {
  test(`renovar a sessão falha (${nome}): guarda tudo e não pede o PIN`, async () => {
    guardado();
    falso.rede = servidor({ login });
    await assert.rejects(api.usina(), (e) => e instanceof A.Falhou && !(e instanceof A.SemSessao));
    assert.equal(falso.cofre.get("sessao-cookie"), "sessao=velha");
    assert.ok(falso.cofre.has("credenciais"));
    assert.deepEqual(perdeu, []);
    assert.equal(await A.temAcesso(), true);
  });
}

test("entrar com o PIN errado não estraga a sessão que já existia", async () => {
  guardado();
  falso.rede = servidor();
  await assert.rejects(A.entrar("ana", "999999"), (e) => A.pinRecusado(e));
  assert.equal(falso.cofre.get("sessao-cookie"), "sessao=velha");
  falso.rede = async () => { throw new TypeError("sem rede"); };
  await assert.rejects(A.entrar("ana", "999999"), (e) => e.status === 0 && !A.pinRecusado(e));
  assert.equal(falso.cofre.get("sessao-cookie"), "sessao=velha");
});

test("várias chamadas com a sessão vencida fazem uma entrada só", async () => {
  guardado();
  falso.rede = servidor();
  await Promise.all([api.usina(), api.faturas(), api.current()]);
  assert.equal(falso.pedidos.filter((p) => p.url.endsWith(LOGIN)).length, 1);
});

test("sem conexão liga e desliga com as respostas", async () => {
  falso.cofre.set("sessao-cookie", "sessao=boa");
  await assert.rejects(api.usina(), (e) => e.status === 0 && e.message === A.SEM_REDE);
  assert.equal(A.semConexao(), true);
  falso.rede = servidor();
  await api.usina();
  assert.equal(A.semConexao(), false);
  falso.rede = async () => new Response("Internal Server Error", { status: 500 }); // o site no ar e a API fora
  await assert.rejects(api.usina(), (e) => e.status === 500);
  assert.equal(A.semConexao(), true);
  falso.rede = async () => new Response("<html>entre na rede do hotel</html>", { status: 200 });
  await assert.rejects(api.usina(), A.Falhou, "uma página não pode passar por dados");
});

test("abrir sem internet: o último usuário, ou só o nome do PIN guardado", async () => {
  guardado();
  assert.deepEqual(await A.ultimoUsuario(), { id: 0, login: "ana", master: false });
  falso.rede = servidor();
  await A.conferirUsuario();
  assert.deepEqual(await A.ultimoUsuario(), { id: 7, login: "ana", master: true });
});

test("Sair apaga tudo mesmo sem rede, e a resposta atrasada não vale", async () => {
  falso.cofre.set("sessao-cookie", "sessao=boa").set("credenciais", "{}");
  let soltar;
  falso.rede = (url) => (url.endsWith("/usina") ? new Promise((ok) => { soltar = () => ok(json({ kwp: 1 })); }) : Promise.reject(new TypeError("sem rede")));
  const atrasada = api.usina();
  await respirar();
  await A.sair();
  assert.equal(falso.cofre.size, 0);
  soltar();
  await assert.rejects(atrasada, A.SemSessao);
  assert.deepEqual(perdeu, [], "quem saiu não vê a mensagem de PIN recusado");
});

test("da rede de casa para a rua: testa os endereços e repete pela internet", async () => {
  falso.cofre.set("sessao-cookie", "sessao=boa");
  falso.rede = async (url) => (url.endsWith("/acesso") ? json({ primeiro_acesso: false }) : json({}));
  assert.equal(await A.escolherEndereco(), "casa");
  falso.rede = servidor(); // a rede de casa sumiu
  const deCasa = falso.rede;
  falso.rede = async (url, i) => { if (url.startsWith("http://casa")) throw new TypeError("fora"); return deCasa(url, i); };
  await api.usina();
  assert.equal(A.ondeEstou(), "internet");
});
