// A fila das contas em PDF: ler primeiro, guardar depois, e não perder os arquivos quando a rede cai. Tudo inventado.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { falso, json, limpar, respirar, src } from "./apoio.mjs";

const e = await src("envio");
const itens = () => e.filaAtual().itens;
const estados = () => itens().map((i) => i.estado).join(" ");
const pdf = (nome) => Object.assign(new Blob(["%PDF"]), { name: nome, bytes: async () => new Uint8Array(4) });
const pdfs = (...nomes) => nomes.map(pdf);

/** Um servidor que conhece estes arquivos: nome → { conta, senha, recusa }. Anota o que foi pedido e o que foi gravado. */
function servidor(arquivos) {
  const s = { pedidos: [], gravadas: [], cair: () => false };
  falso.rede = async (url, i) => {
    if (!url.endsWith("/faturas")) return json({}, 404); // a procura do endereço de casa
    const nome = i.body.get("arquivo").name, senha = i.body.get("senha"), so = i.body.get("salvar") === "false";
    s.pedidos.push(`${so ? "lê" : "guarda"} ${nome}${senha ? ` ${senha}` : ""}`);
    if (s.cair(nome, so)) throw new TypeError("Network request failed");
    const a = arquivos[nome];
    if (a.recusa) return json({ detail: a.recusa }, 422);
    if (a.senha && a.senha !== senha) return json({ detail: senha ? "a senha não abriu o arquivo." : "o arquivo está protegido por senha." }, 423);
    if (!so) s.gravadas.push(nome);
    return json({ salva: !so, nova: true, unidade_nova: false, uc: "1", cidade: "Cidade A", papel: "geradora", referencia: "2026-11", valor_total: 100, avisos: [], ...a.conta });
  };
  return s;
}

beforeEach(() => { limpar(); falso.cofre.set("sessao-cookie", "sessao=boa"); e.limparFila(); });

test("lê todos sem gravar nada, e só guarda os pedidos", async () => {
  const s = servidor({ a: {}, b: { recusa: "Conta não importada: é uma foto." }, c: { conta: { referencia: "2026-12" } } });
  await e.escolher(pdfs("a", "b", "c"));
  assert.equal(estados(), "lida recusada lida");
  assert.equal(itens()[1].erro, "Conta não importada: é uma foto.");
  assert.deepEqual(s.gravadas, []);
  const antes = e.filaAtual().mudancas;
  await e.guardar([itens()[2].id]);
  assert.deepEqual([estados(), s.gravadas], ["lida recusada guardada", ["c"]]);
  assert.equal(e.filaAtual().mudancas, antes + 1, "a tela precisa buscar as contas de novo");
});

test("sem internet na leitura: para no primeiro, guarda a lista e continua de onde parou", async () => {
  const s = servidor({ a: {}, b: {}, c: {} });
  s.cair = (nome) => nome === "b";
  await e.escolher(pdfs("a", "b", "c"));
  assert.equal(estados(), "lida espera espera");
  assert.match(e.filaAtual().parou, /Sem conexão/);
  assert.ok(!s.pedidos.includes("lê c"), "não insiste nos outros sem rede");
  s.cair = () => false;
  await e.lerArquivos();
  assert.deepEqual([estados(), e.filaAtual().parou, e.filaAtual().fazendo], ["lida lida lida", null, null]);
  assert.equal(s.pedidos.filter((p) => p === "lê a").length, 1, "o que já foi lido não vai de novo");
});

test("sem internet na gravação: as que faltam continuam prontas e dá para guardar de novo", async () => {
  const s = servidor({ a: {}, b: {}, c: {} });
  await e.escolher(pdfs("a", "b", "c"));
  s.cair = (nome) => nome === "b";
  await e.guardar(itens().map((i) => i.id));
  assert.equal(estados(), "guardada lida lida");
  assert.match(e.filaAtual().parou, /Guardar de novo/);
  assert.equal(s.pedidos.filter((p) => p.startsWith("guarda")).length, 2, "uma gravação sem resposta não se repete sozinha");
  s.cair = () => false;
  await e.guardar(itens().filter((i) => i.estado === "lida").map((i) => i.id));
  assert.deepEqual([estados(), s.gravadas, e.filaAtual().parou], ["guardada guardada guardada", ["a", "b", "c"], null]);
});

test("senha: pede, avisa se está errada, vale para os outros arquivos e some depois de guardar", async () => {
  const s = servidor({ a: { senha: "111" }, b: { senha: "111" }, c: { senha: "222" } });
  await e.escolher(pdfs("a", "b", "c"));
  assert.equal(estados(), "senha senha senha");
  await e.lerDeNovo(itens()[0].id, "999");
  assert.deepEqual([estados(), itens()[0].erro, itens()[0].senha], ["senha senha senha", "a senha não abriu o arquivo.", ""]);
  await e.lerDeNovo(itens()[0].id, "111");
  assert.equal(estados(), "lida lida senha");
  assert.equal(itens()[2].erro, "o arquivo está protegido por senha.", "quem não digitou nada não lê que errou a senha");
  await e.guardar(itens().map((i) => i.id));
  assert.deepEqual(s.gravadas, ["a", "b"]);
  assert.deepEqual(itens().map((i) => i.senha), ["", "", ""]);
  assert.ok(!JSON.stringify([...falso.cofre, ...falso.arquivos]).includes("111"), "a senha não fica no telefone");
});

test("arquivos escolhidos enquanto outros são lidos entram na fila; nunca duas leituras juntas", async () => {
  servidor({ a: {}, b: {} });
  const rede = falso.rede;
  let juntas = 0, maximo = 0;
  falso.rede = async (...x) => { maximo = Math.max(maximo, ++juntas); await respirar(2); juntas--; return rede(...x); };
  const um = e.escolher(pdfs("a"));
  await e.escolher(pdfs("b"));
  await um;
  assert.deepEqual([estados(), maximo], ["lida lida", 1]);
});

test("fechar a lista no meio da leitura: a resposta atrasada não volta para a tela nem atrapalha a próxima lista", async () => {
  const s = servidor({ a: {}, b: {} });
  s.cair = (nome) => nome === "a";
  const um = e.escolher(pdfs("a"));
  e.limparFila();
  await e.escolher(pdfs("b"));
  await um;
  assert.deepEqual([estados(), e.filaAtual().parou], ["lida", null]);
});

test("um arquivo que o telefone não abre (na nuvem, sem internet) pode ser lido de novo sem escolher outra vez", async () => {
  servidor({ a: {} });
  const a = pdf("a");
  let baixado = false;
  a.bytes = async () => { if (!baixado) throw new Error("nuvem"); return new Uint8Array(4); };
  await e.escolher([a]);
  assert.equal(estados(), "recusada");
  baixado = true;
  await e.lerDeNovo(itens()[0].id);
  assert.equal(estados(), "lida");
});

test("PIN recusado no meio: os arquivos continuam na lista para depois de entrar", async () => {
  falso.rede = async () => json({ detail: "Entre." }, 401);
  await e.escolher(pdfs("a"));
  assert.deepEqual([estados(), e.filaAtual().fazendo], ["espera", null]);
  assert.match(e.filaAtual().parou, /entrar de novo/);
});

test("o servidor antigo já grava ao ler: a conta aparece como guardada", async () => {
  falso.rede = async () => json({ nova: true, referencia: "2026-11", cidade: "Cidade A" });
  const antes = e.filaAtual().mudancas;
  await e.escolher(pdfs("a"));
  assert.deepEqual([estados(), e.filaAtual().mudancas], ["guardada", antes + 1]);
});

test("casa nova só entra se a pessoa disser que sim, e a resposta vale para todas as contas dela", async () => {
  servidor({ a: {}, b: { conta: { uc: "2", unidade_nova: true } }, c: { conta: { uc: "2", unidade_nova: true, referencia: "2026-12" } } });
  await e.escolher(pdfs("a", "b", "c"));
  const casas = [{ uc: "1" }];
  const vao = (u) => itens().map((i) => e.vaiGuardar(i, u));
  assert.deepEqual(vao(casas), [true, false, false]);
  assert.deepEqual(vao(null), [true, false, false], "sem saber quais casas existem, pergunta");
  assert.deepEqual(vao([]), [true, true, true], "na primeira vez todas são novas");
  e.querer(e.junto(itens()[1], itens(), casas), true);
  assert.deepEqual(vao(casas), [true, true, true]);
  e.querer(e.junto(itens()[0], itens(), casas), false);
  assert.deepEqual(vao(casas), [false, true, true]);
  assert.equal(e.precisaConfirmar(itens()[2], [{ uc: "1" }, { uc: "2" }]), false, "a casa já entrou no painel");
});

test("dois arquivos da mesma conta: diz qual se repete", async () => {
  servidor({ a: {}, b: { recusa: "não" }, c: {} });
  await e.escolher(pdfs("a", "b", "c"));
  assert.deepEqual(itens().map((i) => e.repeteQual(i, itens())), [0, 0, 1]);
});
