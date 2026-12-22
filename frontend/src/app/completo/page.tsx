// src/app/completo/page.tsx — Painel completo: todas as medidas, gráficos e tabelas
"use client";

import { memo, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import useSWR from "swr";
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { useLeitura } from "@/hooks/useLeitura";
import { useSunriseSunset } from "@/hooks/useSunriseSunset";
import { useAlerts, V_DESLIGA, V_GRID_MAX, V_GRID_MIN } from "@/hooks/useAlerts";
import { AlertPanel } from "@/components/AlertPanel";
import { GraficosContas } from "@/components/GraficosContas";
import { Tabela, type Coluna } from "@/components/Tabela";
import { WeatherCard } from "@/components/WeatherCard";
import { COR, Indicador, Painel, Vazio, dica, eixo, legenda } from "@/components/charts";
import { api } from "@/lib/api";
import { energiaCheia } from "@/lib/faturas";
import { dataBR, diaCurto, hojeISO, mesCurto, num, reais } from "@/lib/format";
import type { DiaGeracao, Fatura, FaturasResumo, TelemetryRecord, Usina } from "@/types/telemetry";

const SECOES = [
  ["agora", "Agora"], ["curvas", "Curvas do dia"], ["geracao", "Geração"],
  ["energia", "Energia e custos"], ["faturas", "Faturas"], ["sistema", "Sistema"],
] as const;

const campo = "bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-solar-500";
const link = "text-sm text-slate-200 underline underline-offset-2 hover:text-white";

export default function CompletoPage() {
  const { d, isLoading } = useLeitura();
  const { solFirme } = useSunriseSunset();
  const avisos = useAlerts(d, solFirme);
  const { data: usina }   = useSWR("usina", api.usina, { refreshInterval: 300_000 });
  const { data: faturas } = useSWR("faturas", api.faturas);

  // Os blocos crescem conforme os dados chegam; reposiciona quem veio por um link com âncora
  const pronto = !!d && !!usina && !!faturas;
  useEffect(() => {
    if (pronto && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [pronto]);

  return (
    <div className="p-4 md:p-6 max-w-[1600px] mx-auto">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="text-2xl font-bold">Painel completo</h1>
        <p className="text-sm text-slate-400">
          {d ? `Última leitura em ${dataBR(d.timestamp)} às ${d.timestamp.slice(11, 19)}` : isLoading ? "Carregando…" : "Sem leituras"}
        </p>
      </header>

      <nav aria-label="Seções" className="sticky top-14 md:top-0 z-30 -mx-4 md:-mx-6 px-4 md:px-6 py-3 bg-slate-950 flex gap-2 overflow-x-auto">
        {SECOES.map(([id, nome]) => (
          <a key={id} href={`#${id}`} className="shrink-0 text-sm text-slate-200 border border-slate-700 rounded-full px-3 py-1 hover:bg-slate-800">{nome}</a>
        ))}
      </nav>

      <div className="space-y-8 mt-2">
        <Secao id="agora" titulo="Agora">
          <AlertPanel alerts={avisos} />
          {d ? <Agora d={d} u={usina} /> : <Vazio>{isLoading ? "Carregando…" : "Nenhuma leitura do inversor ainda."}</Vazio>}
        </Secao>
        <Secao id="curvas" titulo="Curvas do dia"><Curvas /></Secao>
        <Secao id="geracao" titulo="Geração"><Geracao u={usina} porKwh={faturas?.economia_por_kwh} /></Secao>
        <Secao id="energia" titulo="Energia e custos das casas">
          {faturas?.faturas.length ? <><TotaisContas r={faturas} /><GraficosContas r={faturas} /></> : <SemFaturas />}
        </Secao>
        <Secao id="faturas" titulo="Faturas">
          {faturas?.faturas.length ? <TabelaFaturas r={faturas} /> : <SemFaturas />}
        </Secao>
        <Secao id="sistema" titulo="Sistema"><Sistema /></Secao>
      </div>
    </div>
  );
}

const SemFaturas = () => <Vazio>Nenhuma conta de luz importada. <Link href="/contas" className={link}>Importar contas</Link></Vazio>;

function Secao({ id, titulo, children }: { id: string; titulo: string; children: ReactNode }) {
  return (
    <section id={id} className="space-y-4 scroll-mt-32 md:scroll-mt-16">
      <h2 className="text-lg font-bold">{titulo}</h2>
      {children}
    </section>
  );
}

// ─── Agora ───────────────────────────────────────────────────────────────────

const STATUS: Record<number, string> = { 0: "Em repouso", 1: "Verificando a rede", 2: "Gerando", 3: "Com defeito", 4: "Atualizando", 5: "Com defeito" };

/** Lista de medidas em pares nome/valor */
function Medidas({ itens }: { itens: [string, string, string?][] }) {
  return (
    <dl className="divide-y divide-slate-800 text-sm">
      {itens.map(([nome, valor, nota]) => (
        <div key={nome} className="flex items-baseline justify-between gap-3 py-2">
          <dt className="text-slate-300">{nome}{nota && <span className="block text-xs text-slate-400">{nota}</span>}</dt>
          <dd className="text-white font-semibold tabular-nums text-right">{valor}</dd>
        </div>
      ))}
    </dl>
  );
}

function Agora({ d, u }: { d: TelemetryRecord; u?: Usina }) {
  const dc = d.p_pv1 + d.p_pv2;
  const limiteA = u?.i_max_mppt_a ?? 26;
  // Quando o sol muda depressa, a saída lida pode ser de um instante antes da entrada e a conta passaria de 100%
  const aproveitamento = dc > 200 && d.p_ativa_total <= dc ? (d.p_ativa_total / dc) * 100 : null;
  const fases = [[2, d.v_l2, d.i_l2], [3, d.v_l3, d.i_l3]].filter(([, v]) => v > 10);
  const entrada = (n: 1 | 2, v: number, i: number, p: number) => (
    <Painel titulo={`Entrada PV${n} das placas`} nota={v < 50 && dc > 500 ? "Sem placas ligadas" : undefined}>
      <Medidas itens={[
        ["Potência", `${num(p)} W`],
        ["Tensão", `${num(v, 1)} V`],
        ["Corrente", `${num(i, 1)} A`],
        ["Uso do limite de corrente", `${num((i / limiteA) * 100)}%`, `Limite de ${num(limiteA)} A`],
        ["Parte da geração", dc > 0 ? `${num((p / dc) * 100)}%` : "–"],
      ]} />
    </Painel>
  );

  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-3">
        <Indicador rotulo="Saída do inversor" valor={num(d.p_ativa_total)} unidade="W" cor="text-solar-400"
          progresso={u ? (d.p_ativa_total / u.inversor_w) * 100 : null}
          nota={u && `${num((d.p_ativa_total / u.inversor_w) * 100)}% de ${num(u.inversor_w / 1000)} kW`} />
        <Indicador rotulo="Entrada das placas" valor={num(dc)} unidade="W"
          progresso={u ? (dc / (u.kwp * 1000)) * 100 : null}
          nota={u && `${num((dc / (u.kwp * 1000)) * 100)}% dos ${num(u.kwp, 2)} kWp`} />
        <Indicador rotulo="Aproveitamento" valor={aproveitamento != null ? num(aproveitamento, 1) : "–"} unidade={aproveitamento != null ? "%" : undefined} nota="Saída ÷ entrada" />
        <Indicador rotulo="Gerado no dia" valor={num(d.e_dia, 1)} unidade="kWh"
          progresso={u ? (d.e_dia / u.previsto_dia_kwh) * 100 : null} nota={u && `Esperado: ${num(u.previsto_dia_kwh, 1)} kWh`} />
        <Indicador rotulo="Gerado desde o início" valor={num(d.e_total)} unidade="kWh" nota={u && `Desde ${dataBR(u.inicio)}`} />
        <Indicador rotulo="Temperatura interna" valor={num(d.temp_inversor, 1)} unidade="°C"
          cor={d.temp_inversor >= 65 ? "text-amber-400" : "text-white"} nota="Aviso a partir de 65 °C" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-4">
        {entrada(1, d.v_pv1, d.i_pv1, d.p_pv1)}
        {entrada(2, d.v_pv2, d.i_pv2, d.p_pv2)}
        <Painel titulo="Rede elétrica e inversor">
          <Medidas itens={[
            ["Situação", STATUS[d.status_code] ?? `Código ${d.status_code}`],
            ["Tensão", `${num(d.v_l1, 1)} V`, `Normal de ${V_GRID_MIN} a ${V_GRID_MAX} V; em ${V_DESLIGA} V ele se desliga`],
            ["Corrente", `${num(d.i_l1, 1)} A`],
            ...fases.map(([n, v, i]): [string, string] => [`Fase ${n}`, `${num(v, 1)} V, ${num(i, 1)} A`]),
            ["Frequência", `${num(d.f_grid, 2)} Hz`, "Normal perto de 60 Hz"],
            ["Fator de potência", num(d.fator_potencia, 2)],
          ]} />
        </Painel>
        <WeatherCard />
      </div>
    </>
  );
}

// ─── Curvas do dia ───────────────────────────────────────────────────────────

const hora = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? String(Math.round(m % 60)).padStart(2, "0") : ""}`;

type Serie = { chave: string; nome: string; cor: string; tracejada?: boolean };

const Curvas = memo(function Curvas() {
  const hoje = hojeISO();
  const [dia, setDia] = useState(hoje);
  const { data, error, isLoading } = useSWR(["curvas", dia], () => api.curva(dia, dia),
    { refreshInterval: dia === hoje ? 60_000 : 0 });

  const pontos = useMemo(() => {
    return (data?.data ?? []).map((r) => ({
      ...r, min: Number(r.timestamp.slice(11, 13)) * 60 + Number(r.timestamp.slice(14, 16)) + Number(r.timestamp.slice(17, 19)) / 60,
    }));
  }, [data]);

  const temPv2 = pontos.some((p) => p.v_pv2 > 50);
  const pv = (grandeza: "v" | "i" | "p"): Serie[] => [
    { chave: `${grandeza}_pv1`, nome: "Entrada PV1", cor: COR.sobra },
    ...(temPv2 ? [{ chave: `${grandeza}_pv2`, nome: "Entrada PV2", cor: COR.recebedora }] : []),
  ];

  return (
    <>
      <label className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
        Dia
        <input type="date" value={dia} max={hoje} onChange={(e) => e.target.value && setDia(e.target.value)} className={campo} />
      </label>
      {error ? <Vazio>Não foi possível carregar as curvas.</Vazio>
        : pontos.length === 0 ? <Vazio>{isLoading ? "Carregando…" : `Não há leituras em ${dataBR(dia)}.`}</Vazio> : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <Curva titulo="Potência" unidade="W" pontos={pontos} zero altura={280} className="xl:col-span-2"
            series={[{ chave: "p_ativa_total", nome: "Saída do inversor", cor: COR.geradora }, ...pv("p")]} />
          <Curva titulo="Corrente das placas" unidade="A" casas={1} pontos={pontos} zero series={pv("i")}
            limite={{ valor: 26, texto: "Limite por entrada" }} />
          <Curva titulo="Tensão das placas" unidade="V" pontos={pontos} series={pv("v")} />
          <Curva titulo="Energia acumulada" unidade="kWh" casas={1} pontos={pontos} zero series={[{ chave: "e_dia", nome: "Gerado no dia", cor: COR.geradora }]} />
          <Curva titulo="Temperatura do inversor" unidade="°C" casas={1} pontos={pontos} series={[{ chave: "temp_inversor", nome: "Temperatura", cor: COR.recebedora }]} />
          <Curva titulo="Tensão da rede" unidade="V" casas={1} pontos={pontos} series={[{ chave: "v_l1", nome: "Tensão", cor: COR.geradora }]} />
          <Curva titulo="Frequência da rede" unidade="Hz" casas={2} pontos={pontos} series={[{ chave: "f_grid", nome: "Frequência", cor: COR.geradora }]} />
        </div>
      )}
    </>
  );
});

function Curva({ titulo, unidade, casas = 0, pontos, series, zero, limite, altura = 210, className }: {
  titulo: string; unidade: string; casas?: number; pontos: object[]; series: Serie[]; zero?: boolean;
  limite?: { valor: number; texto: string }; altura?: number; className?: string;
}) {
  return (
    <Painel titulo={`${titulo} (${unidade})`} className={className}
      nota={limite && `A linha tracejada é o limite por entrada: ${num(limite.valor)} ${unidade}.`}>
      <ResponsiveContainer width="100%" height={altura}>
        <LineChart data={pontos} syncId="dia" margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={COR.grade} />
          <XAxis dataKey="min" type="number" domain={["dataMin", "dataMax"]} tickFormatter={(m: number) => hora(Math.round(m))} minTickGap={40} {...eixo} />
          <YAxis {...eixo} domain={zero ? [0, limite ? (max: number) => Math.max(max, limite.valor + 4) : "auto"] : ["auto", "auto"]} tickFormatter={(v: number) => num(v, v % 1 ? Math.max(casas, 1) : 0)} />
          <Tooltip {...dica} cursor={{ stroke: COR.eixo, strokeOpacity: 0.5 }} labelFormatter={(m: number) => `Às ${hora(Math.floor(m))}`}
            formatter={(v: number) => `${num(v, casas)} ${unidade}`} />
          {series.length > 1 && <Legend {...legenda} />}
          {limite && <ReferenceLine y={limite.valor} stroke={COR.neutro} strokeDasharray="5 4" />}
          {series.map((s) => (
            <Line key={s.chave} dataKey={s.chave} name={s.nome} stroke={s.cor} strokeWidth={2} dot={false} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </Painel>
  );
}

// ─── Geração ─────────────────────────────────────────────────────────────────

const Geracao = memo(function Geracao({ u, porKwh }: { u?: Usina; porKwh?: number | null }) {
  const [periodo, setPeriodo] = useState(30);
  const { data } = useSWR(["diario", periodo], () => api.diario(periodo), { refreshInterval: 300_000 });
  const dias = data?.dias ?? [];
  const previsto = u?.previsto_dia_kwh;

  const colunas: Coluna<DiaGeracao>[] = [
    { nome: "Dia", valor: (x) => x.dia, formato: (v) => dataBR(String(v)) },
    { nome: "Gerado (kWh)", valor: (x) => x.kwh, formato: (v) => num(Number(v), 1), soma: true },
    { nome: "Do esperado", valor: (x) => (previsto ? (x.kwh / previsto) * 100 : null), formato: (v) => `${num(Number(v))}%` },
    { nome: "kWh por kWp", valor: (x) => (u ? x.kwh / u.kwp : null), formato: (v) => num(Number(v), 2), ajuda: "Produção para cada kWp de placa; serve para comparar usinas" },
    { nome: "Valor em créditos", valor: (x) => (porKwh ? x.kwh * porKwh : null), formato: (v) => reais(Number(v)), soma: true },
    { nome: "Pico de saída (W)", valor: (x) => x.pico_ac_w },
    { nome: "Pico das placas (W)", valor: (x) => x.pico_dc_w },
    { nome: "Corrente máx. (A)", valor: (x) => x.i_mppt_max_a, formato: (v) => num(Number(v), 1), ajuda: "Maior corrente em uma entrada" },
    { nome: "Temp. máx. (°C)", valor: (x) => x.temp_max_c, formato: (v) => num(Number(v), 1) },
    { nome: "1ª leitura", valor: (x) => x.primeira_leitura.slice(11, 16) },
    { nome: "Leituras", valor: (x) => x.leituras },
  ];

  return (
    <>
      {u && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Painel titulo="Gerado e esperado" acao={<Link href="/usina" className={link}>Diagnóstico</Link>}>
            <Medidas itens={[
              ["Desde o início", `${num(u.e_total_kwh)} kWh`, `Esperado: ${num(u.previsto_total_kwh)} kWh em ${num(u.dias)} dias`],
              ["Desempenho", `${num(u.desempenho_pct, 1)}%`],
              ["Média por mês", `${num(u.media_mes_kwh)} kWh`, `Esperado: ${num(u.previsto_mes_kwh)} kWh`],
              ["Deixou de gerar", `${num(u.perda_total_kwh)} kWh`, `Cerca de ${num(u.perda_mes_kwh)} kWh por mês`],
              ["Neste mês", `${num(u.mes.kwh, 1)} kWh`, u.mes.desde ? `${u.mes.dias_medidos} ${u.mes.dias_medidos === 1 ? "dia medido" : "dias medidos"}, desde ${diaCurto(u.mes.desde)}` : undefined],
            ]} />
          </Painel>
          <Painel titulo="Dados da usina">
            <Medidas itens={[
              ["Placas", `${u.placas} de ${u.placa_wp} W`],
              ["Potência das placas", `${num(u.kwp, 3)} kWp`, u.entrada_max_w ? `O inversor aceita até ${num(u.entrada_max_w / 1000)} kW` : undefined],
              ["Potência do inversor", `${num(u.inversor_w / 1000)} kW`, u.inversor_max_w ? `Até ${num(u.inversor_max_w / 1000)} kW no pico` : undefined],
              ["Início da operação", dataBR(u.inicio)],
              ["Maior corrente em 3 dias", u.entradas.i_max_a != null ? `${num(u.entradas.i_max_a, 1)} A` : "–", `Limite de ${num(u.i_max_mppt_a)} A por entrada`],
              ["Entradas em uso", !u.entradas.amostras ? "Sem leituras com sol" : u.entradas.vazia ? `Só a PV${3 - u.entradas.vazia}` : "PV1 e PV2"],
            ]} />
          </Painel>
        </div>
      )}
      <Painel titulo="Dia a dia" nota={previsto ? `A linha tracejada é o esperado: ${num(previsto, 1)} kWh por dia.` : undefined}
        acao={
          <select aria-label="Período" value={periodo} onChange={(e) => setPeriodo(Number(e.target.value))} className={campo}>
            <option value={7}>7 dias</option><option value={30}>30 dias</option><option value={90}>90 dias</option><option value={365}>12 meses</option>
          </select>
        }>
        {dias.length === 0 ? <Vazio>Nenhum dia medido neste período.</Vazio> : (
          <>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={dias.map((x) => ({ ...x, rotulo: diaCurto(x.dia) }))} margin={{ top: 8, right: 0, left: -20, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={COR.grade} />
                <XAxis dataKey="rotulo" {...eixo} minTickGap={12} />
                <YAxis {...eixo} domain={[0, 60]} ticks={[0, 20, 40, 60]} />
                <Tooltip {...dica} formatter={(v: number) => [`${num(v, 1)} kWh`, "Gerado"]} />
                <Bar dataKey="kwh" fill={COR.geradora} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                {previsto && <ReferenceLine y={previsto} stroke={COR.neutro} strokeWidth={2} strokeDasharray="5 4" />}
              </BarChart>
            </ResponsiveContainer>
            <div className="mt-4"><Tabela colunas={colunas} linhas={[...dias].reverse()} id={(x) => x.dia} arquivo="geracao-por-dia.csv" /></div>
          </>
        )}
      </Painel>
    </>
  );
});

// ─── Contas ──────────────────────────────────────────────────────────────────

const TotaisContas = memo(function TotaisContas({ r }: { r: FaturasResumo }) {
  const t = r.totais;
  if (!t.meses.length) return null;
  const n = t.meses.length;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Painel titulo={`Energia, ${mesCurto(t.meses[0])} a ${mesCurto(t.meses[n - 1])}`}>
        <Medidas itens={[
          ["Puxada da rede", `${num(t.consumo_kwh)} kWh`, `${num(t.consumo_kwh / n)} kWh por mês`],
          ["Enviada à rede pelas placas", `${num(t.injetado_kwh)} kWh`, `${num(t.injetado_kwh / n)} kWh por mês`],
          ["Abatida com créditos", `${num(t.compensado_kwh)} kWh`, `${num((t.compensado_kwh / t.consumo_kwh) * 100)}% do que foi puxado`],
          ["Sem crédito, a preço cheio", `${num(t.pago_cheio_kwh)} kWh`],
          ["Créditos guardados hoje", `${num(r.saldo_atual_kwh)} kWh`],
        ]} />
      </Painel>
      <Painel titulo="Dinheiro no mesmo período">
        <Medidas itens={[
          ["Economia com o solar", reais(t.economia_rs), r.economia_por_kwh ? `${reais(r.economia_por_kwh)} por kWh abatido` : undefined],
          ["Total pago", reais(t.pago_rs), `${reais(t.pago_rs / n)} por mês`],
          ["Energia não coberta pelos créditos", reais(t.energia_rs)],
          ["Taxa dos fios", reais(t.ajuste_gd_rs)],
          ["Iluminação pública", reais(t.cip_rs)],
          ["Juros e multa", reais(t.encargos_rs)],
          ...(t.outros_rs ? [["Outras cobranças", reais(t.outros_rs)] as [string, string]] : []),
        ]} />
      </Painel>
    </div>
  );
});

const rs = (v: number | string) => reais(Number(v));

const COLUNAS_FATURA: Coluna<Fatura>[] = [
  { nome: "Mês", valor: (f) => f.referencia, formato: (v) => mesCurto(String(v)) },
  { nome: "Casa", valor: (f) => f.cidade },
  { grupo: "Resultado", nome: "Total pago", valor: (f) => f.valor_total, formato: rs, soma: true },
  { grupo: "Resultado", nome: "Economia", valor: (f) => f.economia_rs, formato: rs, soma: true },
  { grupo: "Energia (kWh)", nome: "Puxada da rede", valor: (f) => f.consumo_kwh, soma: true },
  { grupo: "Energia (kWh)", nome: "Por dia", valor: (f) => (f.dias ? f.consumo_kwh / f.dias : null), formato: (v) => num(Number(v), 1) },
  { grupo: "Energia (kWh)", nome: "Enviada à rede", valor: (f) => f.injetado_kwh, soma: true },
  { grupo: "Energia (kWh)", nome: "Gerada", valor: (f) => f.geracao_kwh, soma: true },
  { grupo: "Energia (kWh)", nome: "Usada direto das placas", valor: (f) => f.autoconsumo_kwh, soma: true },
  { grupo: "Créditos (kWh)", nome: "Abatidos", valor: (f) => f.compensado_kwh, soma: true },
  { grupo: "Créditos (kWh)", nome: "Faltaram", valor: (f) => f.pago_cheio_kwh, soma: true, atencao: true, ajuda: "Energia paga a preço cheio por falta de crédito" },
  { grupo: "Créditos (kWh)", nome: "Para a outra casa", valor: (f) => f.sobra_kwh, soma: true },
  { grupo: "Créditos (kWh)", nome: "Recebidos", valor: (f) => f.recebido_kwh, soma: true },
  { grupo: "Créditos (kWh)", nome: "Guardados", valor: (f) => f.saldo_kwh, ajuda: "Reserva no fim do mês" },
  { grupo: "Como se chegou ao valor", nome: "Tarifa por kWh", valor: (f) => f.tarifa, formato: (v) => `R$ ${num(Number(v), 4)}` },
  { grupo: "Como se chegou ao valor", nome: "Energia a preço cheio", valor: (f) => energiaCheia(f), formato: rs, soma: true },
  { grupo: "Como se chegou ao valor", nome: "Desconto", valor: (f) => -f.credito_rs, formato: rs, soma: true },
  { grupo: "Como se chegou ao valor", nome: "Taxa dos fios", valor: (f) => f.ajuste_gd_rs, formato: rs, soma: true },
  { grupo: "Como se chegou ao valor", nome: "Iluminação", valor: (f) => f.cip_rs, formato: rs, soma: true },
  { grupo: "Como se chegou ao valor", nome: "Bandeira", valor: (f) => f.bandeira_rs || null, formato: rs, soma: true },
  { grupo: "Como se chegou ao valor", nome: "Juros e multa", valor: (f) => f.encargos_rs || null, formato: rs, soma: true, atencao: true },
  { grupo: "Como se chegou ao valor", nome: "Outras cobranças", valor: (f) => f.outros_rs || null, formato: rs, soma: true },
  { grupo: "Leitura", nome: "Dias", valor: (f) => f.dias },
  { grupo: "Leitura", nome: "Início", valor: (f) => f.leitura_inicio, formato: (v) => dataBR(String(v)) },
  { grupo: "Leitura", nome: "Fim", valor: (f) => f.leitura_fim, formato: (v) => dataBR(String(v)) },
  { grupo: "Leitura", nome: "Vencimento", valor: (f) => f.vencimento, formato: (v) => dataBR(String(v)) },
];

const TabelaFaturas = memo(function TabelaFaturas({ r }: { r: FaturasResumo }) {
  const [uc, setUc] = useState("");
  const linhas = r.faturas.filter((f) => !uc || f.uc === uc).reverse();
  const parciais = [...new Set(r.faturas.map((f) => f.referencia))].filter((x) => !r.totais.meses.includes(x));
  const opcoes = [{ uc: "", cidade: "Todas as casas" }, ...r.unidades];
  return (
    <Painel titulo="Todas as faturas, item por item"
      nota="Clique no nome de uma coluna para ordenar. Energia a preço cheio − desconto + taxas = total pago."
      acao={<Link href="/contas" className={`${link} whitespace-nowrap`}>Ver explicado</Link>}>
      <Tabela colunas={COLUNAS_FATURA} linhas={linhas} id={(f) => f.uc + f.referencia} arquivo="faturas.csv"
        filtros={opcoes.map((o) => (
          <button key={o.uc} type="button" aria-pressed={uc === o.uc} onClick={() => setUc(o.uc)}
            className={`text-sm rounded-full px-3 py-1 border ${uc === o.uc ? "bg-slate-200 text-slate-900 border-slate-200" : "border-slate-700 text-slate-200 hover:bg-slate-800"}`}>
            {o.cidade}
          </button>
        ))} />
      {!uc && parciais.length > 0 && (
        <p className="text-xs text-slate-400 mt-3">
          O total da tabela inclui {parciais.map(mesCurto).join(", ")}, que não tem conta de todas as casas. Os resumos acima contam só os meses completos.
        </p>
      )}
    </Painel>
  );
});

// ─── Sistema ─────────────────────────────────────────────────────────────────

const GRAVIDADE = { critical: "Grave", warning: "Atenção", info: "Informação" } as const;

const Sistema = memo(function Sistema() {
  const { data: resumo }  = useSWR("summary", () => api.summary(), { refreshInterval: 60_000 });
  const { data: alertas } = useSWR("alertas-recentes", () => api.alerts({ limite: 8 }), { refreshInterval: 60_000 });
  const { data: logs }    = useSWR("logs-stats", api.logsStats, { refreshInterval: 300_000 });
  const lista = alertas?.alertas ?? [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Painel titulo="Coleta de dados hoje" acao={<Link href="/logs" className={link}>Ver logs</Link>}>
        <Medidas itens={[
          ["Leituras", num(resumo?.total_leituras)],
          ["Primeira leitura", resumo?.primeira_leitura?.slice(11, 19) ?? "–"],
          ["Última leitura", resumo?.ultima_leitura?.slice(11, 19) ?? "–"],
          ["Maior potência", `${num(resumo?.pico_potencia_w)} W`],
          ["Maior temperatura", `${num(resumo?.temp_maxima_c, 1)} °C`],
          ["Avisos nos logs", num(logs?.por_nivel.WARNING ?? (logs ? 0 : null))],
          ["Erros nos logs", num(logs ? (logs.por_nivel.ERROR ?? 0) + (logs.por_nivel.CRITICAL ?? 0) : null)],
        ]} />
      </Painel>
      <Painel titulo="Últimos alertas registrados" acao={<Link href="/alertas" className={link}>Ver todos</Link>}>
        {lista.length === 0 ? <p className="text-sm text-slate-400">Nenhum alerta registrado.</p> : (
          <ul className="divide-y divide-slate-800 text-sm">
            {lista.map((a) => (
              <li key={a.id} className="py-2">
                <p className="text-slate-200">{a.title}</p>
                <p className="text-xs text-slate-400">
                  {diaCurto(a.timestamp)} às {a.timestamp.slice(11, 16)}, {GRAVIDADE[a.severity]}{a.resolved ? ", resolvido" : ", em aberto"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Painel>
    </div>
  );
});
