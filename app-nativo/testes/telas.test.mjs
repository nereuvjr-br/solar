// O que as telas dizem, com um servidor de mentira. Todos os números são inventados.
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

import { falso, limpar, src } from "./apoio.mjs";
import { abrir as montarTela, servir, tela } from "./telas.mjs";

const { Avisos } = await tela("Avisos"), { Inicio } = await tela("Inicio"), { Completo } = await tela("Completo"), { Contas } = await tela("Contas"), { Usina: UsinaTela } = await tela("Usina");
const { guardarCopia } = await src("cache"), { INICIO } = await src("regrasAvisos");

const MEIO_DIA = new Date(2026, 11, 21, 12).getTime();
const SOL = { dia: "2026-12-21", nascer: "05:10", por: "18:20", firme_das: "06:10", firme_ate: "17:35", latitude: 0, longitude: 0 };
/** Meio-dia, sol nas placas, rede ligada e nada saindo */
const PARADA = {
  id: 1, timestamp: "2026-12-21 11:59:55", v_pv1: 380, i_pv1: 0, p_pv1: 0, v_pv2: 380, i_pv2: 0, p_pv2: 0, v_l1: 225, v_l2: 0, v_l3: 0, i_l1: 0, i_l2: 0, i_l3: 0,
  f_grid: 60, p_ativa_total: 0, fator_potencia: 0, e_dia: 3, e_total: 100, temp_inversor: 40, status_code: 1, delta_s: 5,
};
const GERANDO = { ...PARADA, p_pv1: 2000, i_pv1: 6, p_pv2: 2000, i_pv2: 6, p_ativa_total: 3900, fator_potencia: 1, status_code: 2 };
const aviso = (id, alert_id, severity, x = {}) => ({
  id, timestamp: "2026-12-21 11:15:00", alert_id, severity, title: alert_id, message: "O que fazer.\nMedida", resolved: 0, resolved_at: null, lido: 0, ultima_vez: "2026-12-21 11:59:30", ocorrencias: 1, ...x,
});
/** GET /alertas com estes avisos, com os filtros que as telas usam */
const alertas = (...l) => (u) => {
  const ids = u.searchParams.get("ids")?.split(","), abertos = u.searchParams.has("apenas_ativos");
  return { alertas: l.filter((a) => (!ids || ids.includes(String(a.id))) && (!abertos || !a.resolved)), total_nao_lidos: l.filter((a) => !a.lido).length, banco_id: "b", maior_id: Math.max(0, ...l.map((a) => a.id)) };
};
const conta = (uc, referencia, x = {}) => ({
  uc, referencia, papel: "geradora", cidade: `Cidade ${uc}`, leitura_inicio: null, leitura_fim: null, dias: 30, vencimento: `${referencia}-20`, valor_total: 100, consumo_kwh: 200, tarifa: 1, injetado_kwh: 250,
  compensado_kwh: 200, credito_rs: 120, ajuste_gd_rs: 30, cip_rs: 15, bandeira_rs: 0, encargos_rs: 0, pago_cheio_kwh: 0, economia_rs: 90, energia_rs: 0, saldo_kwh: null, sobra_kwh: 50, geracao_kwh: null,
  autoconsumo_kwh: null, recebido_kwh: null, ...x,
});
const faturas = (meses, ...l) => ({
  unidades: [...new Map(l.map((f) => [f.uc, { uc: f.uc, papel: f.papel, cidade: f.cidade }])).values()], faturas: l, historico: [], saldo_atual_kwh: 0, economia_por_kwh: 0.5, consumo_medio_mes: 200, injetado_medio_mes: 250,
  totais: { meses, injetado_kwh: 250, consumo_kwh: 200, compensado_kwh: 200, pago_cheio_kwh: 0, pago_rs: 100, economia_rs: 90, ajuste_gd_rs: 30, cip_rs: 15, encargos_rs: 0, energia_rs: 0 },
});

let abertas = [];
const abrir = (...p) => { const t = montarTela(...p); abertas.push(t); return t; };
beforeEach(() => { limpar(); falso.cofre.set("sessao-cookie", "sessao=boa"); mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: MEIO_DIA }); });
afterEach(() => { abertas.forEach((t) => t.fechar()); abertas = []; mock.timers.reset(); });
/** O texto de "Agora" na tela Avisos, sem o histórico */
const agora = (t) => t.slice(t.indexOf("\nAgora\n"), t.indexOf("\nHistórico\n"));

test("o servidor tem um grave em aberto que a leitura não mostra: nenhuma tela diz que está tudo bem", async () => {
  servir({ "/sol": SOL, "/current": PARADA, "/alertas": alertas(aviso(7, "sem_producao", "critical", { message: "Há sol nas placas e a rede está ligada.\nSaída: 0 W e 225 V" })) });
  const a = agora(await abrir(Avisos, { aoLer() {} }).ver());
  assert.doesNotMatch(a, /Tudo certo/);
  assert.match(a, /A usina não está gerando\nHá sol nas placas e a rede está ligada\.\nSaída: 0 W e 225 V/);
  const i = await abrir(Inicio).ver();
  assert.match(i, /⛔\nA usina não está gerando\nEla precisa de atenção/);
  assert.match(i, /Está tudo bem com o sistema\?\nNão\. Há um problema que precisa de ação\./);
  assert.match(i, /❌\nFuncionamento do inversor\nPrecisa de ação/);
  assert.match(await abrir(Completo).ver(), /A usina não está gerando\nHá sol nas placas/);
});

test("sem nada em aberto, as telas dizem que está tudo bem; sem a resposta dos avisos, ainda não", async () => {
  const rotas = { "/sol": SOL, "/current": GERANDO, "/alertas": alertas(aviso(7, "fault", "critical", { resolved: 1, resolved_at: "2026-12-21 11:40:00" }), aviso(8, "fora_do_ar", "info")) };
  servir(rotas);
  assert.match(agora(await abrir(Avisos, { aoLer() {} }).ver()), /Tudo certo com a usina/);
  const i = await abrir(Inicio).ver();
  assert.match(i, /Gerando bem agora/);
  assert.match(i, /Sim, nada precisa da sua atenção agora/);
  servir({ ...rotas, "/alertas": undefined });
  assert.doesNotMatch(agora(await abrir(Avisos, { aoLer() {} }).ver()), /Tudo certo/);
  assert.match(await abrir(Inicio).ver(), /Conferindo os avisos do servidor/);
});

test("voltou a gerar e o servidor ainda não encerrou o aviso: o Início mostra a geração, e Avisos não diz que está tudo certo", async () => {
  servir({ "/sol": SOL, "/current": GERANDO, "/alertas": alertas(aviso(7, "sem_producao", "critical")) });
  assert.doesNotMatch(await abrir(Inicio).ver(), /A usina não está gerando/);
  assert.match(agora(await abrir(Avisos, { aoLer() {} }).ver()), /O aviso em andamento se encerra sozinho em alguns minutos/);
});

test("aviso do servidor que não é da usina também aparece no resumo do Início", async () => {
  servir({ "/sol": SOL, "/current": GERANDO, "/alertas": alertas(aviso(7, "disco_cheio", "warning")) });
  const i = await abrir(Inicio).ver();
  assert.match(i, /Gerando bem agora/);
  assert.match(i, /Quase tudo\. Há 1 ponto para conferir\./);
  assert.match(i, /⚠️\nO servidor está ficando sem espaço\nVale conferir/);
});

test("sem comunicação há mais de 2 minutos: o Início não trata a leitura velha como atual", async () => {
  servir({ "/sol": SOL, "/current": { ...GERANDO, delta_s: 400 }, "/alertas": alertas(aviso(7, "offline", "critical")) });
  const i = await abrir(Inicio).ver();
  assert.match(i, /📡\nSem notícias da usina/);
  assert.match(i, /❌\nComunicação com o inversor/);
  assert.doesNotMatch(i, /Os dados estão atrasados/, "o mesmo problema aparece uma vez só");
});

test("código 5 é defeito em todas as telas; o 4 não passa em branco", async () => {
  servir({ "/sol": SOL, "/current": { ...PARADA, status_code: 5 }, "/alertas": alertas() });
  assert.match(await abrir(Inicio).ver(), /⛔\nO inversor está com defeito\nA usina precisa de atenção/);
  assert.match(await abrir(Completo).ver(), /Situação\nCom defeito\n/);
  servir({ "/sol": SOL, "/current": { ...GERANDO, status_code: 4 }, "/alertas": alertas() });
  assert.match(agora(await abrir(Avisos, { aoLer() {} }).ver()), /O inversor enviou um aviso que não reconhecemos/);
});

test("tocar na notificação sem internet não diz que o aviso sumiu; com o servidor respondendo, diz", async () => {
  guardarCopia("avisos-200", alertas(aviso(40, "fault", "critical", { resolved: 1, lido: 1 }))(new URL("http://x")));
  const t = await abrir(Avisos, { aoLer() {}, abrirId: 50 }).ver();
  assert.match(t, /O aviso que você tocou\nSem conexão com o servidor/);
  assert.doesNotMatch(t, /não está mais no servidor/);
  servir({ "/sol": SOL, "/current": GERANDO, "/alertas": alertas(aviso(40, "fault", "critical", { resolved: 1, lido: 1 })) });
  assert.match(await abrir(Avisos, { aoLer() {}, abrirId: 50 }).ver(), /O aviso que você tocou\nEste aviso não está mais no servidor/);
});

test("sem internet, o que estava aberto na cópia não vira problema de agora", async () => {
  guardarCopia("avisos-200", alertas(aviso(40, "fault", "critical"))(new URL("http://x")));
  guardarCopia("current", GERANDO);
  mock.timers.setTime(MEIO_DIA + 3_600_000);
  const ver = async () => {
    const a = agora(await abrir(Avisos, { aoLer() {} }).ver());
    assert.match(a, /Sem falar com o servidor, não dá para saber/);
    assert.doesNotMatch(a, /O inversor está com defeito/);
  };
  await ver();
  servir({ "/sol": SOL, "/current": GERANDO }); // a leitura chega, mas a lista de avisos não
  await ver();
});

test("grave em aberto: diz que repete e como parar; depois de marcar como lido, diz que não repete mais", async () => {
  const a = aviso(50, "fault", "critical");
  servir({ "/sol": SOL, "/current": { ...PARADA, status_code: 3 }, "/alertas": (u) => alertas(a)(u), "/alertas/lido": () => { a.lido = 1; return { updated: 1 }; } });
  falso.cofre.set("estado-avisos", JSON.stringify({ ...INICIO, inicio: false, visto: 50, mostrados: [{ id: 50, alert_id: "fault", severity: "critical", aberto: true, toques: 1, toque: MEIO_DIA }] }));
  const t = abrir(Avisos, { aoLer() {}, abrirId: 50 });
  assert.match(await t.ver(), /toca de novo de tempos em tempos durante o dia\. Para ele parar de repetir, toque em Marcar como lido\./);
  const depois = await t.tocar("Marcar como lido");
  assert.match(depois, /Este telefone não vai mais repetir este aviso\./);
  assert.doesNotMatch(depois, /toca de novo|Parar os lembretes/);
});

test("lido em outro aparelho: este ainda repete, e o texto fala do botão que está na tela", async () => {
  servir({ "/sol": SOL, "/current": { ...PARADA, status_code: 3 }, "/alertas": alertas(aviso(50, "fault", "critical", { lido: 1 })) });
  falso.cofre.set("estado-avisos", JSON.stringify({ ...INICIO, inicio: false, visto: 50, mostrados: [{ id: 50, alert_id: "fault", severity: "critical", aberto: true, toques: 1, toque: MEIO_DIA }] }));
  const t = abrir(Avisos, { aoLer() {}, abrirId: 50 });
  assert.match(await t.ver(), /Para ele parar de repetir, toque em Parar os lembretes neste telefone\./);
  const depois = await t.tocar("Parar os lembretes neste telefone");
  assert.match(depois, /Este telefone não vai mais repetir este aviso\.\nLembretes parados neste telefone\./);
});

test("a sobra da conta só vai para outra casa se houver outra casa", async () => {
  servir({ "/faturas": faturas(["2026-11"], conta("A", "2026-11")) });
  const so = await abrir(Contas).ver();
  assert.match(so, /200 kWh abateram esta conta e sobraram 50 kWh de crédito\./);
  assert.doesNotMatch(so, /outra casa\./);
  servir({ "/faturas": faturas(["2026-11"], conta("A", "2026-11"), conta("B", "2026-11", { papel: "recebedora", sobra_kwh: null, injetado_kwh: null })) });
  assert.match(await abrir(Contas).ver(), /200 kWh abateram esta conta e 50 foram para Cidade B\./);
  servir({ "/faturas": faturas(["2026-11"], conta("A", "2026-11", { sobra_kwh: 0 })) });
  assert.match(await abrir(Contas).ver(), /200 kWh abateram esta conta\./);
});

test("dinheiro economizado: um mês, vários meses e nenhum", async () => {
  const ver = async (...p) => { servir({ "/sol": SOL, "/current": GERANDO, "/alertas": alertas(), "/faturas": faturas(...p) }); return abrir(Inicio).ver(); };
  assert.match(await ver(["2026-12"], conta("A", "2026-12")), /Contando a conta de Dez\/26\./);
  assert.match(await ver(["2026-12"], conta("A", "2026-12"), conta("B", "2026-12")), /Contando as contas de Dez\/26\./);
  assert.match(await ver(["2026-11", "2026-12"], conta("A", "2026-11"), conta("A", "2026-12")), /Somando as contas de Nov\/26 a Dez\/26\./);
  assert.match(await ver([]), /Adicione as contas de luz na aba Contas/);
});

// ─── Usina ───────────────────────────────────────────────────────────────────

const USINA = {
  placas: 17, placa_wp: 605, kwp: 10.285, inversor_w: 10000, i_max_mppt_a: 26, inicio: "2025-01-01", dias: 500, previsto_dia_kwh: 44.57, previsto_mes_kwh: 1337,
  entradas: { amostras: 900, vazia: 2, i_max_a: 26.2 }, mes: { kwh: 100, dias_medidos: 3, desde: "2026-12-01", previsto_kwh: 134 },
  e_total_kwh: 18000, previsto_total_kwh: 22285, desempenho_pct: 82, perda_total_kwh: 4000, media_mes_kwh: 1100, perda_mes_kwh: 237,
};
const ETIQUETA = { inversor_max_w: 11000, entrada_max_w: 13000, placas_max: 21, ganho_ligacao_pct: 3 };

for (const [nome, extra] of [["com o servidor novo", ETIQUETA], ["com uma resposta antiga, sem os dados da etiqueta", {}]]) {
  test(`a tela Usina não promete o que a ligação não dá, ${nome}`, async () => {
    servir({ "/usina": { ...USINA, ...extra }, "/faturas": faturas([]) });
    const t = await abrir(UsinaTela, { aoVoltar() {} }).ver();
    assert.match(t, /Separar as duas deve render cerca de 3%, ou 33 kWh por mês/);
    assert.match(t, /Só corrigir a ligação\n1\.133 kWh/);
    assert.match(t, /Corrigir \+ 4 placas\n1\.400 kWh/);
    assert.doesNotMatch(t, /15 kW|\+ 7 placas|NaN|undefined/);
  });
}
