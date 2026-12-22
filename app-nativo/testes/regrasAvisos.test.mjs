// Os avisos no celular: as regras (regrasAvisos.ts) e a checagem inteira (tarefa.ts) contra um servidor e um Android de mentira.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, beforeEach, mock, test } from "node:test";

import { falso, json, limpar, respirar, src } from "./apoio.mjs";

// O Android de mentira: `lista` é o que está na lista de notificações (chave → conteúdo); `sons` é tudo o que apareceu, na ordem.
const cel = (globalThis.celular = {});
const EXPO = {
  "expo-notifications": `
    const c = globalThis.celular;
    export const AndroidImportance = { NONE: 2, DEFAULT: 5, HIGH: 6, MAX: 7 }, AndroidNotificationPriority = { MAX: "max", HIGH: "high", DEFAULT: "default" }, AndroidNotificationVisibility = { PUBLIC: 1 };
    export const setNotificationHandler = () => {};
    export const setNotificationChannelAsync = async (id, x) => { c.canais[id] = x; };
    export const deleteNotificationChannelAsync = async () => {};
    export const getNotificationChannelAsync = async (id) => c.canais[id] ?? null;
    export const getPermissionsAsync = async () => ({ granted: c.permitido, status: c.permitido ? "granted" : "denied" });
    export const requestPermissionsAsync = async () => { c.pediu++; };
    export const dismissNotificationAsync = async (k) => { c.lista.delete(k); };
    export const scheduleNotificationAsync = async ({ identifier: chave, content, trigger }) => {
      if (c.falha?.(chave)) throw new Error("o Android recusou");
      const n = { chave, titulo: content.title, texto: content.body, data: content.data, canal: trigger.channelId, som: content.sound === false ? "" : trigger.channelId === "grave" ? "sirene" : "som", vibra: !!content.vibrate };
      c.lista.set(chave, n);
      c.sons.push(n);
    };`,
  "expo-task-manager": `
    const c = globalThis.celular;
    export const defineTask = (nome, f) => { c.tarefa = f; };
    export const isTaskRegisteredAsync = async () => c.registrada;`,
  "expo-background-task": `
    const c = globalThis.celular;
    export const BackgroundTaskResult = { Success: 1, Failed: 2 };
    export const registerTaskAsync = async () => { c.registrada = true; };
    export const unregisterTaskAsync = async () => { c.registrada = false; };`,
};
registerHooks({
  resolve: (nome, contexto, proximo) => (nome in EXPO ? { url: `expo:${nome}`, shortCircuit: true } : proximo(nome, contexto)),
  load: (url, contexto, proximo) => (url.startsWith("expo:") ? { format: "module", source: EXPO[url.slice(5)], shortCircuit: true } : proximo(url, contexto)),
});

const R = await src("regrasAvisos"), T = await src("tarefa"), X = await src("textosAvisos");
const { avisosDaLeitura, juntarAvisos } = await src("alertas");

const as = (h, m = 0, dia = 21) => new Date(2026, 11, dia, h, m);
const SOL = { dia: "2026-12-21", nascer: "05:10", por: "18:20", firme_das: "06:10", firme_ate: "17:35", latitude: 0, longitude: 0 };
const ts = (d) => `2026-12-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:10`;

/** O servidor da usina, com as regras do contrato: uma linha aberta por tipo, reabre até 30 min, piorou = linha nova. */
const srv = {};
function zerarServidor() { Object.assign(srv, { linhas: [], proximo: 1, banco: "banco-1", vivo: true, internet: true, pin: true, dia: null, atraso: null }); }
const PESO = { info: 0, warning: 1, critical: 2 };
function abrir(alert_id, severity, d, x = {}) {
  const ant = srv.linhas.filter((a) => a.alert_id === alert_id).at(-1);
  const recente = ant && (!ant.resolved || d - new Date(ant.resolved_at) < 30 * 60_000);
  if (recente && PESO[severity] <= PESO[ant.severity]) {
    if (ant.resolved) Object.assign(ant, { lido: 0 });
    return Object.assign(ant, { resolved: 0, resolved_at: null, ultima_vez: ts(d), ocorrencias: ant.ocorrencias + 1 });
  }
  if (ant && !ant.resolved) resolver(alert_id, d);
  const a = { id: srv.proximo++, timestamp: ts(d), alert_id, severity, title: `Título ${alert_id}`, message: `Texto do servidor.\nMedida ${alert_id}`, resolved: 0, resolved_at: null, lido: 0, lido_at: null, ultima_vez: ts(d), ocorrencias: 1, ...x };
  srv.linhas.push(a);
  return a;
}
function resolver(alert_id, d) { for (const a of srv.linhas) if (a.alert_id === alert_id && !a.resolved) Object.assign(a, { resolved: 1, resolved_at: ts(d) }); }

async function rede(url, init) {
  const u = new URL(url), q = u.searchParams, c = u.pathname.replace("/api/solar", "");
  if (!srv.internet || u.hostname === "casa.teste") throw new TypeError("Network request failed");
  if (u.hostname.endsWith("gstatic.com")) return new Response(null, { status: 204 });
  if (!srv.vivo) return new Response("<html>530</html>", { status: 530 });
  if (srv.atraso) await srv.atraso;
  if (c === "/login") return srv.pin ? json({ ok: true }, 200, { "set-cookie": "sessao=boa; Path=/" }) : json({ detail: "Usuário ou PIN incorretos." }, 401);
  if (!srv.pin) return json({ detail: "Entre no painel." }, 401);
  if (c === "/sol") return json(SOL);
  if (c === "/summary") return json(srv.dia ?? { total_leituras: 0, kwh_dia: null });
  if (c === "/usina") return json({ previsto_dia_kwh: 40 });
  if (c === "/faturas") return json({ economia_por_kwh: 0.5 });
  if (c !== "/alertas") return json({ detail: "não existe" }, 404);
  let l = [...srv.linhas];
  if (q.has("depois_de")) l = l.filter((a) => a.id > Number(q.get("depois_de")));
  else if (q.has("ids")) l = l.filter((a) => q.get("ids").split(",").includes(String(a.id)));
  else l = l.filter((a) => !q.has("apenas_ativos") || !a.resolved).reverse();
  return json({ alertas: l.slice(0, Number(q.get("limite") ?? 100)), total_nao_lidos: 0, banco_id: srv.banco, maior_id: Math.max(0, ...srv.linhas.map((a) => a.id)) });
}

beforeEach(() => {
  limpar();
  zerarServidor();
  Object.assign(cel, { lista: new Map(), sons: [], permitido: true, pediu: 0, canais: cel.canais ?? {}, registrada: false, falha: null });
  falso.rede = rede;
  falso.cofre.set("sessao-cookie", "sessao=boa").set("credenciais", JSON.stringify({ login: "ana", pin: "000000" }));
  mock.timers.enable({ apis: ["Date"], now: as(12) });
  return T.ligarTarefa();
});
afterEach(async () => { await T.desligarTarefa(); mock.timers.reset(); });

/** Faz a checagem na hora dada e devolve o que apareceu nela */
async function checar(d) {
  if (d) mock.timers.setTime(d.getTime());
  const antes = cel.sons.length;
  await T.verificarAvisos().catch(() => {});
  return cel.sons.slice(antes);
}
const estado = () => JSON.parse(falso.cofre.get("estado-avisos") ?? "null");
const resumo = (l) => l.map((n) => `${n.chave} ${n.som || "calado"}`);

// ─── Primeira vez, atualização e banco trocado ───────────────────────────────

test("primeira checagem depois de entrar: avisa do que está aberto agora, e só disso", async () => {
  abrir("temp_warn", "warning", as(9));
  resolver("temp_warn", as(9, 30));
  abrir("offline", "critical", as(11, 40));
  assert.deepEqual(resumo(await checar()), ["aviso-2 sirene"]);
  assert.deepEqual([estado().visto, estado().inicio, estado().banco], [2, false, "banco-1"]);
  assert.deepEqual(await checar(as(12, 1)), []);
});

test("sair e entrar de novo: o que está aberto toca outra vez", async () => {
  abrir("fault", "critical", as(11));
  await checar();
  await T.desligarTarefa();
  assert.equal(estado(), null);
  assert.deepEqual(await checar(as(12, 5)), [], "entre desligar e entrar de novo, nada");
  assert.equal(estado(), null);
  await T.ligarTarefa();
  assert.deepEqual(resumo(await checar(as(12, 10))), ["aviso-1 sirene"]);
});

test("atualizou da 2.0.2: os avisos que já tinham tocado não tocam de novo", async () => {
  for (let i = 0; i < 130; i++) { abrir("i_pv1_crit", "critical", as(10, 0, 19)); resolver("i_pv1_crit", as(10, 0, 18)); }
  abrir("offline", "critical", as(11));
  falso.cofre.set("ultimo-aviso-visto", String(srv.linhas.at(-1).id));
  assert.deepEqual(await checar(), []);
  assert.equal(falso.cofre.has("ultimo-aviso-visto"), false);
  abrir("fault", "critical", as(12, 10));
  assert.deepEqual(resumo(await checar(as(12, 15))), [`aviso-${srv.linhas.at(-1).id} sirene`]);
});

test("atualizou da 2.0.2 com um grave aberto: não toca na hora, mas lembra, avisa que resolveu e que voltou", async () => {
  abrir("freq", "warning", as(8)); resolver("freq", as(8, 5));
  abrir("fault", "critical", as(9, 30));
  falso.cofre.set("ultimo-aviso-visto", "2");
  const saiu = [];
  for (let m = 0; m <= 390; m += 15) {
    if (m === 300) resolver("fault", as(14, 58));
    if (m === 330) abrir("fault", "critical", as(15, 25));
    for (const n of await checar(as(10, m))) saiu.push(`${new Date().toTimeString().slice(0, 5)} ${n.chave} ${n.som || "calado"}`);
  }
  assert.deepEqual(saiu, ["11:00 aviso-2 sirene", "14:00 aviso-2 sirene", "15:00 aviso-2 calado", "15:30 aviso-2 sirene"]);
});

test("atualizou da 2.0.2 sem resposta do servidor: acompanha os abertos na próxima; de cada tipo, só a linha mais nova", async () => {
  for (const h of [9, 10, 11]) srv.linhas.push({ ...abrirSolta("fault", "critical", as(h)), resolved: 0, resolved_at: null }); // o servidor antigo repetia a linha
  falso.cofre.set("ultimo-aviso-visto", "3");
  srv.vivo = false;
  await checar();
  assert.deepEqual(estado().mostrados, []);
  srv.vivo = true;
  await checar(as(12, 15));
  assert.deepEqual(estado().mostrados.map((m) => [m.id, m.aberto]), [[3, true]]);
  assert.deepEqual(resumo(await checar(as(13, 15))), ["aviso-3 sirene"]);
});

test("banco recriado ou restaurado: recomeça pelos abertos", async () => {
  for (let i = 0; i < 5; i++) { abrir("freq", "warning", as(8, 0, 10 + i)); resolver("freq", as(8, 5, 10 + i)); }
  abrir("fault", "critical", as(11));
  await checar();
  assert.equal(estado().visto, 6);
  // outro banco, com os ids do começo
  zerarServidor();
  srv.banco = "banco-2";
  abrir("temp_warn", "warning", as(9)); resolver("temp_warn", as(9, 20));
  abrir("sem_producao", "critical", as(12, 5));
  assert.deepEqual(resumo(await checar(as(12, 10))), ["aviso-2 sirene"]);
  assert.equal(cel.lista.has("aviso-6"), false, "a notificação do banco antigo sai da lista");
  assert.deepEqual([estado().visto, estado().banco], [2, "banco-2"]);
  // outro banco, já com mais avisos do que este telefone tinha visto
  srv.banco = "banco-3";
  abrir("temp_crit", "critical", as(12, 12)); resolver("temp_crit", as(12, 13)); abrir("fault", "critical", as(12, 14));
  assert.deepEqual(resumo(await checar(as(12, 15))), ["aviso-2 sirene", "aviso-4 sirene"]);
  // cópia antiga do mesmo banco: o banco_id é o mesmo, mas o maior id diminuiu
  srv.linhas = srv.linhas.slice(0, 1);
  srv.proximo = 2;
  Object.assign(srv.linhas[0], { resolved: 0, resolved_at: null });
  assert.deepEqual(resumo(await checar(as(12, 20))), ["aviso-1 som"]);
  assert.equal(estado().visto, 1);
});

test("cópia restaurada com o mesmo banco_id e os ids perdidos já usados de novo: o grave novo toca", async () => {
  for (let i = 0; i < 4; i++) { abrir("freq", "warning", as(8, 0, 10 + i)); resolver("freq", as(8, 5, 10 + i)); }
  await checar();
  assert.deepEqual([estado().visto, estado().marca], [4, { id: 4, em: ts(as(8, 0, 13)) }]);
  assert.deepEqual(await checar(as(12, 5)), [], "com o banco igual, nada recomeça");
  // a cópia ia até o aviso 3; o problema aberto ganhou de novo o id 4 antes da checagem
  srv.linhas.length = 3;
  srv.proximo = 4;
  abrir("fault", "critical", as(12, 10));
  assert.deepEqual(resumo(await checar(as(12, 15))), ["aviso-4 sirene"]);
  assert.deepEqual([estado().visto, estado().marca.em], [4, ts(as(12, 10))]);
  for (const m of [16, 30, 45]) assert.deepEqual(await checar(as(12, m)), [], "recomeça uma vez só");
  // de novo, com o maior id já além do que este telefone tinha visto
  srv.linhas.length = 3;
  srv.proximo = 4;
  abrir("temp_warn", "warning", as(12, 50)); resolver("temp_warn", as(12, 52));
  abrir("sem_producao", "critical", as(12, 55));
  assert.deepEqual(resumo(await checar(as(13))), ["aviso-5 sirene"]);
  assert.equal(cel.lista.has("aviso-4"), false, "a notificação do banco perdido sai da lista");
});

// ─── Rajada, repetição e o que já passou ─────────────────────────────────────

test("rajada: 131 linhas do mesmo problema viram uma notificação; problemas diferentes, uma cada", async () => {
  await checar();
  for (let i = 0; i < 131; i++) srv.linhas.push(abrirSolta("i_pv1_crit", "critical", as(10, 12 + Math.floor(i / 4))));
  for (const [id, g] of [["temp_warn", "warning"], ["freq", "warning"], ["disco_cheio", "warning"], ["fault", "critical"], ["temp_crit", "critical"], ["sem_producao", "critical"], ["offline", "critical"], ["i_pv2_limite", "warning"], ["novo_tipo", "info"]]) abrir(id, g, as(12, 5));
  const l = await checar(as(12, 10));
  assert.equal(l.length, 10);
  assert.equal(new Set(l.map((n) => n.chave)).size, 10);
  const sol = l.find((n) => n.data.alert_id === "i_pv1_crit");
  assert.deepEqual([sol.titulo, sol.som, sol.data.id], ["Parte do sol está sendo desperdiçada", "", 131]);
  assert.match(sol.texto, /^Aconteceu às 10:44 e já voltou ao normal\. Foram 131 vezes, a primeira às 10:12\.$/);
  assert.deepEqual(l.map((n) => n.som), ["", ...Array(5).fill("som"), ...Array(4).fill("sirene")], "o calado primeiro, o grave por último");
  assert.ok(l.every((n) => n.data.id && n.chave === `aviso-${n.data.id}`));
  assert.equal(estado().visto, 140);
  assert.deepEqual(await checar(as(12, 11)), []);
});
/** Uma linha já resolvida, como o servidor antigo gravava a cada leitura */
function abrirSolta(alert_id, severity, d) { return { id: srv.proximo++, timestamp: ts(d), alert_id, severity, title: "x", message: "26,0 A\n▸ Verifique", resolved: 1, resolved_at: ts(d), lido: 0, ocorrencias: 1 }; }

test("mais de 200 novos: busca todas as páginas", async () => {
  await checar();
  for (let i = 0; i < 450; i++) srv.linhas.push(abrirSolta("freq", "warning", as(9)));
  abrir("fault", "critical", as(12, 5));
  assert.deepEqual(resumo(await checar(as(12, 10))), ["aviso-450 calado", "aviso-451 sirene"]);
  assert.equal(estado().visto, 451);
});

test("resolvido antes da checagem: conta que aconteceu, sem sirene", async () => {
  await checar(as(14, 45));
  abrir("offline", "critical", as(14, 49));
  resolver("offline", as(15, 1));
  const [n, ...mais] = await checar(as(15, 5));
  assert.equal(mais.length, 0);
  assert.deepEqual([n.som, n.vibra, n.canal, n.titulo], ["", false, "info", "Sem comunicação com o inversor"]);
  assert.equal(n.texto, "Aconteceu das 14:49 às 15:01 e já voltou ao normal.");
  assert.deepEqual(n.data, { id: 1, alert_id: "offline" });
  assert.deepEqual(await checar(as(15, 20)), []);
});

test("resolvido em outro dia: diz a data; o que se resolveu há mais de uma semana fica só na lista", async () => {
  await checar(as(8, 0, 10));
  abrir("freq", "warning", as(9, 0, 11)); resolver("freq", as(9, 10, 11));
  abrir("fault", "critical", as(17, 0, 20)); resolver("fault", as(6, 20, 21));
  abrir("temp_warn", "warning", as(13, 0, 20)); resolver("temp_warn", as(14, 0, 20));
  assert.deepEqual((await checar(as(8))).map((n) => n.texto), [
    "Aconteceu de 20/12 às 17:00 até 21/12 às 06:20 e já voltou ao normal.", "Aconteceu em 20/12, das 13:00 às 14:00, e já voltou ao normal.",
  ]);
});

test("o painel ficou fora do ar: aviso que já nasce resolvido traz a explicação do servidor", async () => {
  await checar();
  abrir("fora_do_ar", "info", as(12, 5), { message: "Não houve leituras de 21/12 às 10:00 até 21/12 às 12:05." });
  resolver("fora_do_ar", as(12, 5));
  const [n] = await checar(as(12, 10));
  assert.deepEqual([n.som, n.titulo, n.texto], ["", "O painel ficou fora do ar", "Não houve leituras de 21/12 às 10:00 até 21/12 às 12:05."]);
});

test("resolveu depois de mostrado: troca a notificação por uma calada, uma vez", async () => {
  await checar();
  abrir("fault", "critical", as(12, 5));
  await checar(as(12, 10));
  resolver("fault", as(12, 40));
  const [n] = await checar(as(12, 45));
  assert.deepEqual([n.chave, n.som, n.vibra, n.canal, n.titulo], ["aviso-1", "", false, "info", "✅ Resolvido às 12:40"]);
  assert.match(n.texto, /O inversor está com defeito\. Começou às 12:05\./);
  assert.equal(cel.lista.size, 1);
  for (let m = 0; m < 120; m += 15) assert.deepEqual(await checar(as(13, m)), []);
  assert.deepEqual(estado().mostrados, [], "depois de 40 min não precisa mais acompanhar");
});

test("o mesmo aviso reaberto em seguida não toca a sirene de novo; mais tarde, toca", async () => {
  await checar();
  abrir("offline", "critical", as(12, 5));
  await checar(as(12, 6));
  resolver("offline", as(12, 20)); await checar(as(12, 21));
  assert.equal(abrir("offline", "critical", as(12, 30)).id, 1);
  const [n] = await checar(as(12, 31));
  assert.deepEqual([n.chave, n.som], ["aviso-1", ""]);
  assert.match(n.texto, /^O problema voltou\./);
  assert.deepEqual(resumo(await checar(as(13, 7))), ["aviso-1 sirene"], "1 h depois do último toque, lembra");
  resolver("offline", as(14, 20)); await checar(as(14, 21));
  abrir("offline", "critical", as(14, 45));
  assert.deepEqual(resumo(await checar(as(14, 46))), ["aviso-1 sirene"], "o último toque foi há mais de 1 h");
});

test("contado como passado e reaberto: agora é um problema aberto que nunca tocou", async () => {
  await checar();
  abrir("offline", "critical", as(12, 5)); resolver("offline", as(12, 15));
  assert.deepEqual(resumo(await checar(as(12, 16))), ["aviso-1 calado"]);
  abrir("offline", "critical", as(12, 30));
  assert.deepEqual(resumo(await checar(as(12, 31))), ["aviso-1 sirene"]);
});

test("reaberto enquanto o telefone dormia: não perde o acompanhamento", async () => {
  await checar();
  abrir("fault", "critical", as(12, 5)); await checar(as(12, 6));
  resolver("fault", as(12, 20)); await checar(as(12, 21));
  await checar(as(12, 40));
  abrir("fault", "critical", as(12, 45));
  assert.deepEqual(resumo(await checar(as(16, 0))), ["aviso-1 sirene"]);
});

test("vai e volta entre as checagens: o telefone não larga o aviso que o servidor ainda pode reabrir", async () => {
  await checar(as(9, 30));
  const eventos = [[abrir, 9, 50], [resolver, 10, 2], [abrir, 10, 21], [resolver, 10, 34], [abrir, 10, 55]];
  const saiu = [];
  for (let m = 50; m <= 275; m += 15) {
    const agora = as(9, m);
    while (eventos.length && as(eventos[0][1], eventos[0][2]) <= agora) {
      const [f, h, min] = eventos.shift();
      if (f === abrir) abrir("fault", "critical", as(h, min)); else resolver("fault", as(h, min));
    }
    for (const n of await checar(agora)) saiu.push(`${agora.toTimeString().slice(0, 5)} ${n.chave} ${n.som || "calado"}`);
  }
  assert.equal(srv.linhas.length, 1, "o servidor usa sempre a mesma linha");
  assert.deepEqual(saiu, ["09:50 aviso-1 sirene", "10:05 aviso-1 calado", "11:05 aviso-1 sirene"]);
});

test("ficou mais grave: a antiga sai da lista (não diz que resolveu) e a nova toca", async () => {
  await checar();
  abrir("disco_cheio", "warning", as(12, 5)); await checar(as(12, 6));
  abrir("disco_cheio", "critical", as(12, 10));
  assert.deepEqual(resumo(await checar(as(12, 11))), ["aviso-2 sirene"]);
  assert.deepEqual([...cel.lista.keys()], ["aviso-2"]);
});

test("a mesma falta de leitura vista de outro jeito toma o lugar da anterior", async () => {
  await checar();
  abrir("sem_dados", "critical", as(12, 5)); await checar(as(12, 6));
  resolver("sem_dados", as(12, 50)); abrir("offline", "critical", as(12, 50));
  assert.deepEqual(resumo(await checar(as(12, 51))), ["aviso-2 sirene"]);
  assert.deepEqual([...cel.lista.keys()], ["aviso-2"]);
  // e, se o telefone só viu depois, não diz que a primeira voltou ao normal
  resolver("offline", as(12, 55)); await checar(as(12, 56));
  abrir("sem_dados", "critical", as(16, 0)); resolver("sem_dados", as(16, 10)); abrir("offline", "critical", as(16, 10));
  assert.deepEqual(resumo(await checar(as(16, 12))), ["aviso-4 sirene"]);
  resolver("offline", as(16, 20)); await checar(as(16, 21));
  // calor crítico que baixou para "mais quente que o normal" se resolveu de verdade
  abrir("temp_warn", "warning", as(17)); abrir("temp_crit", "critical", as(17, 1)); await checar(as(17, 2));
  resolver("temp_crit", as(17, 10));
  assert.equal((await checar(as(17, 11)))[0].titulo, "✅ Resolvido às 17:10");
});

test("tensão que passa de baixa para alta: o aviso novo toma o lugar do antigo, sem dizer que resolveu", async () => {
  await checar();
  abrir("v_grid_low", "warning", as(10, 1)); await checar(as(10, 2));
  resolver("v_grid_low", as(10, 6)); abrir("v_grid_high", "warning", as(10, 6));
  const l = await checar(as(10, 7));
  assert.equal(l.length, 1);
  assert.doesNotMatch(JSON.stringify(l), /Resolvido/);
});

test("servidor antigo, que grava uma linha a cada leitura: não toca a cada linha", async () => {
  await checar();
  const linha = (m, x) => srv.linhas.push({ id: srv.proximo++, timestamp: ts(as(12, m)), alert_id: "fault", severity: "critical", title: "Falha no Inversor", message: "Código 3\n▸ Reinicie", resolved: 0, resolved_at: null, lido: 0, ...x });
  linha(1); linha(1); linha(2);
  const l = await checar(as(12, 3));
  assert.deepEqual(resumo(l), ["aviso-3 sirene"]);
  assert.doesNotMatch(l[0].texto, /▸/);
  linha(4); linha(5);
  assert.deepEqual(await checar(as(12, 6)), []);
  for (const a of srv.linhas) Object.assign(a, { resolved: 1, resolved_at: ts(as(12, 7)) });
  linha(8);
  assert.deepEqual(resumo(await checar(as(12, 9))), ["aviso-6 calado"], "o mesmo problema tocou há menos de 30 min");
});

// ─── Lembretes ───────────────────────────────────────────────────────────────

test("grave em aberto: lembra depois de 1 h e a cada 3 h, só de dia", async () => {
  await checar(as(8));
  abrir("sem_producao", "critical", as(8, 5));
  const tocou = [];
  for (let m = 15; m < 48 * 60; m += 15) for (const n of await checar(as(8, m))) if (n.som === "sirene") tocou.push(`${new Date().getDate()} ${new Date().getHours()}:${String(new Date().getMinutes()).padStart(2, "0")}`);
  assert.deepEqual(tocou, ["21 8:15", "21 9:15", "21 12:15", "21 15:15", "22 6:15", "22 9:15", "22 12:15", "22 15:15", "23 6:15"]);
  assert.match(cel.sons.at(-1).texto, /^Ainda sem solução\. Começou em 21\/12 às 08:05\./);
  assert.equal(cel.lista.size, 1);
});

test("atenção em aberto não repete", async () => {
  await checar(as(8));
  abrir("temp_warn", "warning", as(8, 5));
  assert.equal((await checar(as(8, 15))).length, 1);
  for (let h = 9; h < 18; h++) assert.deepEqual(await checar(as(h)), []);
});

test("marcar como lido neste telefone para os lembretes; no site, não cala o aviso de ninguém", async () => {
  await checar(as(8));
  Object.assign(abrir("fault", "critical", as(8, 5)), { lido: 1, lido_at: ts(as(8, 6)) });
  assert.deepEqual(resumo(await checar(as(8, 15))), ["aviso-1 sirene"], "lido por outra pessoa antes da checagem");
  assert.deepEqual(resumo(await checar(as(9, 15))), ["aviso-1 sirene"]);
  assert.deepEqual(await T.semLembrete(), []);
  await T.pararLembretes([1]);
  assert.deepEqual(await T.semLembrete(), [1]);
  for (let h = 10; h < 18; h++) assert.deepEqual(await checar(as(h, 20)), []);
  resolver("fault", as(17, 30));
  assert.equal((await checar(as(17, 40)))[0].titulo, "✅ Resolvido às 17:30");
});

// ─── A noite ─────────────────────────────────────────────────────────────────

test("queda às 5:45: espera o sol e avisa se continuar; se voltar antes, não incomoda", async () => {
  await checar(as(5, 30));
  abrir("offline", "critical", as(5, 45));
  assert.deepEqual(await checar(as(5, 50)), []);
  assert.deepEqual([estado().visto, estado().pendentes], [1, [1]]);
  assert.deepEqual(await checar(as(6, 5)), []);
  assert.deepEqual(resumo(await checar(as(6, 20))), ["aviso-1 sirene"]);
  assert.deepEqual(estado().pendentes, []);
  resolver("offline", as(7)); await checar(as(7, 5)); await checar(as(8));

  await checar(as(5, 30, 22));
  abrir("offline", "critical", as(5, 45, 22));
  await checar(as(5, 50, 22));
  resolver("offline", as(6, 0, 22));
  assert.deepEqual(await checar(as(6, 30, 22)), []);
  assert.deepEqual([estado().pendentes, estado().visto], [[], 2]);
});

test("queda às 5:45 que só acabou às 7:30, com o telefone desligado: conta o que aconteceu", async () => {
  await checar(as(22, 0, 20));
  abrir("offline", "critical", as(5, 45)); resolver("offline", as(7, 30));
  abrir("sem_dados", "critical", as(23, 0, 20)); resolver("sem_dados", as(5, 0));
  assert.deepEqual((await checar(as(9))).map((n) => n.texto), ["Aconteceu das 05:45 às 07:30 e já voltou ao normal."]);
});

test("queda de dia vista só à noite toca: vale a hora do aviso, não a da checagem", async () => {
  await checar(as(16));
  abrir("offline", "critical", as(16, 50));
  assert.deepEqual(resumo(await checar(as(20))), ["aviso-1 sirene"]);
  assert.deepEqual(await checar(as(22)), [], "de noite não lembra");
});

test("queda ao anoitecer (18:10): espera; no outro dia, ainda aberta, avisa", async () => {
  await checar(as(17));
  abrir("offline", "critical", as(18, 10));
  assert.deepEqual(await checar(as(18, 15)), []);
  assert.deepEqual(await checar(as(4, 0, 22)), []);
  assert.deepEqual(resumo(await checar(as(6, 15, 22))), ["aviso-1 sirene"]);
});

test("defeito declarado de noite não espera o sol", async () => {
  await checar(as(2));
  abrir("fault", "critical", as(2, 5));
  assert.deepEqual(resumo(await checar(as(2, 10))), ["aviso-1 sirene"]);
});

// ─── Preferências ────────────────────────────────────────────────────────────

test("horário de silêncio: atenção aparece calada, grave toca", async () => {
  await checar(as(21));
  abrir("disco_cheio", "warning", as(21, 50));
  assert.deepEqual(resumo(await checar(as(21, 55))), ["aviso-1 som"]);
  abrir("fault_unknown", "warning", as(22, 5)); abrir("temp_crit", "critical", as(22, 5));
  assert.deepEqual(resumo(await checar(as(22, 10))), ["aviso-2 calado", "aviso-3 sirene"]);
  abrir("v_grid_low", "warning", as(5, 50, 22));
  const [n] = await checar(as(5, 59, 22));
  assert.deepEqual([n.som, n.canal], ["", "atencao"]);
  abrir("freq", "warning", as(6, 0, 22));
  assert.equal((await checar(as(6, 0, 22))).at(-1).som, "som");
});

test("as horas do silêncio: atravessando a meia-noite, dentro do dia, iguais e desligado", () => {
  const p = (silencioDas, silencioAte, silencio = true) => ({ ...R.PREFERENCIAS, silencio, silencioDas, silencioAte });
  const horas = (x) => Array.from({ length: 24 }, (_, h) => h).filter((h) => R.calado(x, as(h, 30)));
  assert.deepEqual(horas(p(22, 6)), [0, 1, 2, 3, 4, 5, 22, 23]);
  assert.deepEqual(horas(p(13, 15)), [13, 14]);
  assert.deepEqual(horas(p(7, 7)), []);
  assert.deepEqual(horas(p(22, 6, false)), []);
});

test("tipo desligado não aparece nem volta depois; os outros seguem", async () => {
  await checar();
  await T.guardarPreferencias({ ...R.PREFERENCIAS, warning: false });
  abrir("freq", "warning", as(12, 5)); abrir("fault", "critical", as(12, 5));
  assert.deepEqual(resumo(await checar(as(12, 10))), ["aviso-2 sirene"]);
  await T.guardarPreferencias({ ...R.PREFERENCIAS, critical: false });
  assert.deepEqual(await checar(as(14)), [], "grave desligado também não lembra");
  await T.desligarTarefa();
  assert.equal((await T.lerPreferencias()).critical, false, "sair não apaga as escolhas do telefone");
});

// ─── Notificações bloqueadas ─────────────────────────────────────────────────

test("bloqueadas: nada é dado como visto; ao liberar, chega tudo", async () => {
  await checar();
  cel.permitido = false;
  abrir("fault", "critical", as(12, 5));
  abrir("freq", "warning", as(12, 6)); resolver("freq", as(12, 20));
  assert.deepEqual(await checar(as(12, 30)), []);
  assert.deepEqual([estado().visto, estado().mostrados], [0, []]);
  assert.equal(estado().ultima, as(12, 30).getTime(), "a checagem em si deu certo");
  cel.permitido = true;
  assert.deepEqual(resumo(await checar(as(12, 45))), ["aviso-2 calado", "aviso-1 sirene"]);
  assert.equal(estado().visto, 2);
  assert.equal(cel.pediu, 0, "em segundo plano não pede permissão");
});

test("bloqueadas já na primeira checagem: continua sendo a primeira", async () => {
  cel.permitido = false;
  abrir("temp_warn", "warning", as(9)); resolver("temp_warn", as(9, 30));
  abrir("fault", "critical", as(11));
  await checar();
  assert.equal(estado().inicio, true);
  cel.permitido = true;
  assert.deepEqual(resumo(await checar(as(12, 1))), ["aviso-2 sirene"]);
});

test("uma falha no meio: as outras aparecem, e só a que falhou volta", async () => {
  await checar();
  for (const [id, g] of [["freq", "warning"], ["temp_warn", "warning"], ["fault", "critical"]]) abrir(id, g, as(12, 5));
  cel.falha = (chave) => chave === "aviso-2";
  assert.deepEqual(resumo(await checar(as(12, 10))), ["aviso-1 som", "aviso-3 sirene"]);
  assert.equal(estado().visto, 1);
  cel.falha = null;
  assert.deepEqual(resumo(await checar(as(12, 25))), ["aviso-2 som"]);
  assert.equal(estado().visto, 3);
});

test("a espera do sol não se perde quando a notificação falha", async () => {
  await checar(as(5, 30));
  abrir("offline", "critical", as(5, 45)); await checar(as(5, 50));
  cel.permitido = false;
  await checar(as(6, 30));
  assert.deepEqual(estado().pendentes, [1]);
  cel.permitido = true;
  assert.deepEqual(resumo(await checar(as(6, 45))), ["aviso-1 sirene"]);
});

// ─── Servidor fora do ar, telefone sem internet e PIN recusado ───────────────

test("servidor fora do ar: avisa uma vez depois de 3 falhas em 40 min, e quando volta", async () => {
  await checar(as(14));
  srv.vivo = false;
  assert.deepEqual(await checar(as(14, 5)), []);
  assert.deepEqual(await checar(as(14, 20)), []);
  assert.deepEqual(await checar(as(14, 35)), [], "3 falhas, mas só 30 min");
  const [n] = await checar(as(14, 50));
  assert.deepEqual([n.chave, n.som, n.canal, n.titulo], ["servidor", "som", "atencao", "Sem notícias do servidor da usina desde 14:05"]);
  for (let m = 5; m < 180; m += 15) assert.deepEqual(await checar(as(15, m)), []);
  srv.vivo = true;
  abrir("fora_do_ar", "info", as(18, 5)); resolver("fora_do_ar", as(18, 5));
  const l = await checar(as(18, 10));
  assert.deepEqual(resumo(l), ["servidor calado", "aviso-1 calado"]);
  assert.equal(l[0].titulo, "✅ O servidor da usina voltou a responder às 18:10");
  assert.match(l[0].texto, /desde 14:05\./);
  assert.deepEqual(await checar(as(18, 15)), []);
});

test("duas falhas, mesmo com muito tempo entre elas, ainda não bastam", async () => {
  await checar(as(14));
  srv.vivo = false;
  await checar(as(14, 5));
  assert.deepEqual(await checar(as(16)), []);
  assert.deepEqual(resumo(await checar(as(16, 15))), ["servidor som"]);
});

test("com o aplicativo aberto (uma falha por minuto), também espera os 40 min; uma resposta no meio zera a conta", async () => {
  await checar(as(14));
  srv.vivo = false;
  for (let m = 1; m <= 40; m++) assert.deepEqual(await checar(as(14, m)), []);
  srv.vivo = true; await checar(as(14, 41)); srv.vivo = false;
  for (let m = 42; m < 82; m++) assert.deepEqual(await checar(as(14, m)), []);
  assert.deepEqual(resumo(await checar(as(14, 82))), ["servidor som"]);
});

test("telefone sem internet não conta como servidor fora do ar", async () => {
  await checar(as(8));
  srv.internet = false;
  for (let m = 0; m < 300; m += 15) assert.deepEqual(await checar(as(8, m)), []);
  assert.equal(estado().falhas, 0);
  assert.equal(estado().tentativa, as(12, 45).getTime());
  srv.internet = true;
  assert.deepEqual(await checar(as(13)), []);
});

test("servidor que não responde nada, com internet no telefone, conta", async () => {
  await checar(as(14));
  falso.rede = async (url) => { if (url.includes("gstatic")) return new Response(null, { status: 204 }); throw new TypeError("sem resposta"); };
  for (const m of [5, 25]) await checar(as(14, m));
  assert.deepEqual(resumo(await checar(as(14, 45))), ["servidor som"]);
});

test("PIN recusado: pede para entrar, uma vez; ao entrar, avisa do que está aberto", async () => {
  await checar(as(14));
  abrir("fault", "critical", as(14, 5)); await checar(as(14, 6));
  srv.pin = false;
  const [n] = await checar(as(14, 20));
  assert.deepEqual([n.chave, n.canal, n.som], ["entrar", "atencao", "som"]);
  assert.match(n.titulo, /^Entre de novo/);
  assert.equal(falso.cofre.has("credenciais"), false);
  await respirar();
  for (const m of [35, 50]) assert.deepEqual(await checar(as(14, m)), []);
  srv.pin = true;
  falso.cofre.set("sessao-cookie", "sessao=boa");
  assert.deepEqual(resumo(await checar(as(15))), ["aviso-1 sirene"]);
  assert.equal(cel.lista.has("entrar"), false);
});

test("quem nunca entrou, ou saiu, não recebe nada", async () => {
  falso.cofre.clear();
  assert.deepEqual(await checar(), []);
  assert.equal(falso.pedidos.length, 0);
  assert.equal(estado(), null);
});

test("sair no meio de uma checagem: ela não mostra nem guarda nada", async () => {
  abrir("fault", "critical", as(11));
  let soltar;
  srv.atraso = new Promise((r) => { soltar = r; });
  const andando = T.verificarAvisos().catch(() => {});
  await respirar(5);
  await T.desligarTarefa();
  soltar();
  await andando;
  assert.deepEqual(cel.sons, []);
  assert.equal(estado(), null);
});

test("sair enquanto as notificações aparecem: as seguintes não aparecem e nada fica guardado", async () => {
  await checar();
  abrir("freq", "warning", as(12, 5)); abrir("fault", "critical", as(12, 5));
  let saida;
  cel.falha = () => { saida ??= T.desligarTarefa(); return false; };
  assert.deepEqual(resumo(await checar(as(12, 10))), ["aviso-1 som"]);
  await saida;
  assert.equal(estado(), null);
});

test("guarda a cada notificação: se o Android fechar o aplicativo no meio, a que já tocou não toca de novo", async () => {
  await checar();
  abrir("freq", "warning", as(12, 5)); abrir("fault", "critical", as(12, 5));
  let noMeio;
  cel.falha = (chave) => { if (chave === "aviso-2") noMeio = falso.cofre.get("estado-avisos"); return false; };
  await checar(as(12, 10));
  falso.cofre.set("estado-avisos", noMeio);
  assert.deepEqual(resumo(await checar(as(12, 11))), ["aviso-2 sirene"]);
});

test("duas checagens ao mesmo tempo viram uma", async () => {
  abrir("fault", "critical", as(11));
  await Promise.all([T.verificarAvisos(), T.verificarAvisos(), T.pararLembretes([1])]);
  assert.equal(falso.pedidos.filter((p) => p.url.includes("/alertas")).length, 1);
  assert.deepEqual(resumo(cel.sons), ["aviso-1 sirene"]);
  assert.equal(estado().mostrados[0].ciente, true, "marcar como lido espera a checagem e não é apagado por ela");
});

test("a tarefa em segundo plano informa se deu certo", async () => {
  assert.equal(await cel.tarefa(), 1);
  srv.vivo = false;
  assert.equal(await cel.tarefa(), 2);
});

// ─── Resumo do dia ───────────────────────────────────────────────────────────

test("resumo do dia: uma vez, depois do pôr do sol, calado", async () => {
  srv.dia = { total_leituras: 900, kwh_dia: 42.34 };
  assert.deepEqual(await checar(as(18, 10)), []);
  const [n] = await checar(as(18, 25));
  assert.deepEqual([n.chave, n.som, n.canal, n.titulo], ["resumo", "", "info", "☀️ Hoje a usina gerou 42,3 kWh"]);
  assert.equal(n.texto, "Isso é 106% do esperado para um dia. Vale cerca de R$ 21,17 na conta de luz.");
  for (const m of [40, 60, 120, 300]) assert.deepEqual(await checar(as(18, m)), []);
  assert.deepEqual(await checar(as(7, 0, 22)), []);
  assert.deepEqual(resumo(await checar(as(19, 0, 22))), ["resumo calado"]);
});

test("resumo do dia: sem leituras não aparece; desligado não aparece; bloqueado espera", async () => {
  await checar(as(18, 25));
  assert.equal(cel.sons.length, 0);
  const pedidos = falso.pedidos.filter((p) => p.url.includes("/summary")).length;
  await checar(as(18, 26));
  assert.equal(falso.pedidos.filter((p) => p.url.includes("/summary")).length, pedidos, "não pergunta de novo a cada minuto");
  srv.dia = { total_leituras: 900, kwh_dia: 10 };
  await T.guardarPreferencias({ ...R.PREFERENCIAS, resumo: false });
  assert.deepEqual(await checar(as(19, 0, 22)), []);
  await T.guardarPreferencias(R.PREFERENCIAS);
  cel.permitido = false;
  assert.deepEqual(await checar(as(19, 10, 22)), []);
  cel.permitido = true;
  assert.deepEqual(resumo(await checar(as(19, 20, 22))), ["resumo calado"]);
});

test("resumo do dia sem o esperado e sem o valor: mostra só a energia", () => {
  const a = R.acaoResumo("2026-12-21", { kwh: 0, previsto: null, porKwh: null });
  assert.deepEqual([a.titulo, a.texto], ["☀️ Hoje a usina gerou 0,0 kWh", "Resumo do dia."]);
});

// ─── A tela Avisos e as regras calculadas no telefone ────────────────────────

test("repetições do mesmo dia ficam juntas, com quantas vezes e o período", () => {
  const l = [];
  for (let i = 0; i < 131; i++) l.push(abrirSolta("i_pv1_crit", "critical", as(10, 12 + Math.floor(i / 4), 20)));
  l.push(abrirSolta("i_pv1_crit", "critical", as(9, 0, 19)), abrir("offline", "critical", as(11), { ocorrencias: 3 }), abrirSolta("temp_warn", "warning", as(11, 30)));
  const g = R.agrupar(l);
  assert.deepEqual(g.map((x) => [x.avisos[0].alert_id, x.severity, R.periodoDe(x, as(12))]), [
    ["temp_warn", "warning", "hoje às 11:30"], ["offline", "critical", "3 vezes · hoje, desde 11:00"],
    ["i_pv1_crit", "warning", "19/12 às 09:00"], ["i_pv1_crit", "warning", "131 vezes · 20/12, das 10:12 às 10:44"],
  ]);
  assert.deepEqual([g[1].fim, g[1].lido], [null, false]);
});

test("cada aviso do servidor tem título, explicação e o que fazer; um desconhecido usa o texto do servidor", () => {
  for (const id of ["fault", "fault_unknown", "sem_producao", "offline", "sem_dados", "temp_crit", "temp_warn", "v_grid_low", "v_grid_high", "freq", "i_pv1_limite", "i_pv2_limite", "disco_cheio", "copia_atrasada", "fora_do_ar"]) {
    const t = X.textoDe({ alert_id: id, title: "do servidor", message: "" });
    assert.ok(t.titulo && t.titulo !== "do servidor" && t.significa && t.fazer, id);
  }
  assert.deepEqual(X.textoDe({ alert_id: "xyz", title: "Novo", message: "Frase." }), { titulo: "Novo", significa: "Frase.", fazer: "" });
  assert.equal(X.medidaDe({ alert_id: "temp_crit", message: "Ele pode se desligar.\n75,2 °C, limite de 75 °C" }), "75,2 °C, limite de 75 °C");
  assert.equal(X.medidaDe({ alert_id: "temp_crit", message: "Temp atual: 75.2 °C\n▸ Risco" }), "Temp atual: 75.2 °C");
  assert.equal(X.medidaDe({ alert_id: "xyz", message: "a\nb" }), "");
});

test("inversor desligado da rede: com sol firme avisa mesmo sem gerar", () => {
  const d = { delta_s: 5, status_code: 1, temp_inversor: 40, v_pv1: 380, v_pv2: 380, p_pv1: 0, p_pv2: 0, i_pv1: 0, i_pv2: 0, v_l1: 0, f_grid: 0, p_ativa_total: 0, fator_potencia: 0 };
  const ids = (x, firme) => avisosDaLeitura({ ...d, ...x }, firme).map((a) => a.id);
  assert.deepEqual(ids({}, true), ["v_grid_off"]);
  assert.deepEqual(ids({}, false), []);
  assert.deepEqual(ids({ status_code: 2 }, false), ["v_grid_off"], "gerando, vale a qualquer hora");
  assert.deepEqual(ids({ v_pv1: 100, v_pv2: 100 }, true), [], "sem sol nas placas não é problema");
  assert.deepEqual(ids({ v_l1: 220 }, true), []);
});

test("a tensão avisa antes dos 242 V em que o inversor se desliga, também com ele parado", () => {
  const d = { delta_s: 5, status_code: 2, temp_inversor: 60.3, v_pv1: 300, v_pv2: 300, p_pv1: 2000, p_pv2: 2000, i_pv1: 6.7, i_pv2: 6.7, v_l1: 225, f_grid: 60, p_ativa_total: 3900, fator_potencia: 1 };
  const avisos = (x) => avisosDaLeitura({ ...d, ...x }, true), ids = (x) => avisos(x).map((a) => a.id);
  for (const v of [202, 225, 231, 238]) assert.deepEqual(ids({ v_l1: v }), [], `${v} V é normal aqui`);
  assert.deepEqual(ids({ v_l1: 239.5 }), ["v_grid_high"]);
  assert.deepEqual(ids({ v_l1: 239.5, status_code: 1, p_pv1: 0, p_pv2: 0, p_ativa_total: 0 }), ["v_grid_high"]);
  assert.match(avisos({ v_l1: 239.5 })[0].texto, /se ela passar de 242 V/);
  assert.equal(avisos({ v_l1: 239.5 })[0].detalhe, "239,5 V, aviso acima de 238 V");
  assert.equal(avisos({ v_l1: 199 })[0].detalhe, "199,0 V, aviso abaixo de 202 V");
  assert.deepEqual(avisosDaLeitura({ ...d, v_l1: 201, status_code: 0, p_pv1: 0, p_pv2: 0, p_ativa_total: 0, delta_s: 4 * 3600 }, false), [], "a última leitura do anoitecer não vale a noite toda");
  assert.deepEqual(ids({ p_ativa_total: 3000, fator_potencia: 0.59 }), [], "o fator é calculado e oscila quando o sol muda depressa: não é aviso");
});

test("os códigos do inversor valem o mesmo que no servidor: 3 e 5 são defeito; 0, 1 e 2, normais", () => {
  const d = { delta_s: 5, temp_inversor: 40, v_pv1: 380, v_pv2: 380, p_pv1: 900, p_pv2: 900, i_pv1: 3, i_pv2: 3, v_l1: 220, f_grid: 60, p_ativa_total: 1700, fator_potencia: 1 };
  const ver = (status_code) => avisosDaLeitura({ ...d, status_code }, true).map((a) => `${a.id} ${a.gravidade} ${a.detalhe}`);
  for (const s of [0, 1, 2, undefined]) assert.deepEqual(ver(s), [], String(s));
  for (const s of [3, 5]) assert.deepEqual(ver(s), [`fault critical Status ${s} (Fault)`]);
  for (const s of [4, 9]) assert.deepEqual(ver(s), [`fault_unknown warning Status ${s}`]);
});

test("os avisos da leitura e os abertos no servidor, juntos: um por problema, o mais grave", () => {
  const d = { timestamp: "2026-12-21 12:00:00", p_ativa_total: 0 };
  const local = (id, gravidade) => ({ id, gravidade, titulo: `Da leitura ${id}`, texto: "" });
  const aberto = (alert_id, severity, x = {}) => ({ id: 1, timestamp: "2026-12-21 11:00:00", alert_id, severity, title: "Título", message: "O que fazer.\n10 A", resolved: 0, ...x });
  const ver = (l, s, x = {}) => juntarAvisos(l, s, { ...d, ...x }).map((a) => `${a.id} ${a.gravidade}`);
  assert.deepEqual(juntarAvisos([], [aberto("sem_producao", "critical")], d), [{ id: "sem_producao", gravidade: "critical", titulo: "A usina não está gerando", texto: "O que fazer.", detalhe: "10 A" }]);
  assert.deepEqual(ver([], [aberto("fault", "critical", { resolved: 1 }), aberto("fora_do_ar", "info")]), [], "encerrado ou só informação não conta");
  assert.deepEqual(ver([local("v_grid_off", "critical")], [aberto("sem_producao", "critical")]), ["v_grid_off critical"]);
  assert.deepEqual(ver([local("stale", "warning")], [aberto("offline", "critical")]), ["offline critical"]);
  assert.deepEqual(ver([local("i_pv1_warn", "warning"), local("i_pv2_crit", "warning")], [aberto("i_pv1_limite", "warning")]), ["i_pv1_warn warning", "i_pv2_crit warning"]);
  assert.deepEqual(ver([local("mppt_vazia", "warning")], [aberto("disco_cheio", "warning"), aberto("novo_tipo", "critical")]), ["novo_tipo critical", "mppt_vazia warning", "disco_cheio warning"]);
  // voltou a gerar: o servidor só encerra depois de 3 min, mas a leitura mais nova já mostra
  assert.deepEqual(ver([], [aberto("sem_producao", "critical", { ultima_vez: "2026-12-21 11:59:30" })], { p_ativa_total: 900 }), []);
  assert.deepEqual(ver([], [aberto("sem_producao", "critical", { ultima_vez: "2026-12-21 12:00:30" })], { p_ativa_total: 900 }), ["sem_producao critical"], "leitura mais velha que o aviso não prova nada");
});
