// src/app/page.tsx — Início: a usina explicada para quem não é da área
"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { AlertTriangle, CheckCircle2, ChevronDown, CloudSun, Moon, Sun, WifiOff, XCircle } from "lucide-react";
import { useSolarTelemetry } from "@/hooks/useSolarTelemetry";
import { useSunriseSunset } from "@/hooks/useSunriseSunset";
import { useAlerts, type Alert } from "@/hooks/useAlerts";
import { AlertPanel } from "@/components/AlertPanel";
import { DetalhesTecnicos } from "@/components/DetalhesTecnicos";
import { EnergyFlow } from "@/components/EnergyFlow";
import { WeatherCard } from "@/components/WeatherCard";
import { COR, Indicador, Painel, Vazio, dica, eixo } from "@/components/charts";
import { api } from "@/lib/api";
import { diaCurto, hojeISO, horaLocal, mesCurto, num, reais } from "@/lib/format";
import type { DiaGeracao, FaturasResumo, TelemetryRecord } from "@/types/telemetry";

const link = "text-sm text-slate-200 underline underline-offset-2 hover:text-white";

export default function InicioPage() {
  const { data: ws } = useSolarTelemetry();
  const { data: rest, isLoading } = useSWR("current", () => api.current(), { refreshInterval: 30_000 });
  const hoje = hojeISO();
  const { data: historico } = useSWR(["history-today", hoje], () => api.history(hoje, undefined, 5000), { refreshInterval: 60_000 });
  const { data: usina }   = useSWR("usina", api.usina, { refreshInterval: 300_000 });
  const { data: diario }  = useSWR("diario", () => api.diario(30), { refreshInterval: 300_000 });
  const { data: faturas } = useSWR("faturas", api.faturas);
  const { data: sol, nowSolar, solFirme } = useSunriseSunset();

  // A API informa há quanto tempo é a leitura; o tempo real só vence quando é mais novo
  const d = ws && rest ? (rest.timestamp >= ws.timestamp ? rest : ws) : ws ?? rest ?? null;
  const avisos = useAlerts(d, solFirme);

  if (!d) {
    return (
      <Vazio>
        {isLoading ? "Carregando…" : "Ainda não há dados da usina. Se continuar assim, confira se o inversor e a internet da casa estão ligados."}
      </Vazio>
    );
  }

  // De madrugada o inversor ainda mostra a geração do dia anterior
  const leituraDeHoje = d.timestamp.slice(0, 10) === hoje;
  const geradoHoje = leituraDeHoje ? d.e_dia : 0;
  const previsto = usina?.previsto_dia_kwh;
  const pct = previsto ? (geradoHoje / previsto) * 100 : null;
  const porKwh = faturas?.economia_por_kwh;
  const diaAcabou = !!sol && new Date() > sol.sunset;
  const porSol = sol && !diaAcabou ? ` O sol se põe às ${horaLocal(sol.sunset)}.` : "";

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1200px] mx-auto">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="text-2xl font-bold">Sua energia solar</h1>
        <p className="text-sm text-slate-400">
          Atualizado {leituraDeHoje ? "hoje" : `em ${diaCurto(d.timestamp)}`} às {d.timestamp.slice(11, 16)}
        </p>
      </header>

      <Agora d={d} avisos={avisos} nowSolar={nowSolar} inversorW={usina?.inversor_w ?? 10_000}
        nascer={sol ? horaLocal(sol.sunrise) : null} />

      <AlertPanel alerts={avisos} />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Indicador rotulo="Energia gerada hoje" valor={num(geradoHoje, 1)} unidade="kWh" progresso={pct}
          nota={<>
            {pct != null && <p>{num(pct)}% do esperado para um dia inteiro.{porSol}</p>}
            {porKwh ? <p>Vale cerca de {reais(geradoHoje * porKwh)} na conta de luz.</p> : null}
          </>} />
        <Indicador rotulo="Energia gerada neste mês" valor={num(usina?.mes.kwh)} unidade="kWh"
          progresso={usina?.mes.previsto_kwh ? (usina.mes.kwh / usina.mes.previsto_kwh) * 100 : null}
          nota={usina?.mes.desde && <>
            <p>O esperado até o fim de hoje é {num(usina.mes.previsto_kwh)} kWh.</p>
            {!usina.mes.desde.endsWith("-01") && <p>Contando desde {diaCurto(usina.mes.desde)}, quando o painel começou a medir.</p>}
          </>} />
        <Indicador rotulo="Dinheiro economizado" valor={faturas?.faturas.length ? reais(faturas.totais.economia_rs) : "–"} cor="text-emerald-400"
          nota={faturas?.faturas.length
            ? <p>Somando as contas de {mesCurto(faturas.totais.meses[0])} a {mesCurto(faturas.totais.meses.at(-1)!)}.</p>
            : <Link href="/contas" className={link}>Importe as contas de luz para calcular</Link>} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Saude d={d} avisos={avisos} />
        <WeatherCard />
      </div>

      <Painel titulo="Geração ao longo do dia de hoje"
        nota="Quanto mais alta a curva, mais energia as placas estavam produzindo naquela hora. Quedas rápidas costumam ser nuvens.">
        <GraficoHoje dados={historico?.data ?? []} />
      </Painel>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Painel titulo="Geração dia a dia"
          nota={previsto ? `Cada barra é um dia. A linha tracejada é o esperado: ${num(previsto)} kWh por dia, em média.` : "Cada barra é um dia."}>
          <GraficoDias dias={diario?.dias ?? []} previsto={previsto} />
        </Painel>
        <Contas f={faturas} />
      </div>

      <Recolhido titulo="O que significam essas palavras?"><Glossario /></Recolhido>
      <Recolhido titulo="Detalhes técnicos (para o instalador)">
        <DetalhesTecnicos d={d} historico={historico?.data ?? []} />
      </Recolhido>
    </div>
  );
}

// ─── Situação agora ──────────────────────────────────────────────────────────

/** Compara a potência com aparelhos comuns: ar-condicionado de 12.000 BTUs ≈ 1 kW, lâmpada LED ≈ 10 W */
function comparacao(w: number) {
  const ar = Math.floor(w / 1000);
  if (ar === 1) return "Daria para manter 1 ar-condicionado ligado.";
  if (ar > 1) return `Daria para manter ${ar} aparelhos de ar-condicionado ligados ao mesmo tempo.`;
  return `Daria para acender cerca de ${num(Math.floor(w / 100) * 10)} lâmpadas LED.`;
}

function Agora({ d, avisos, nowSolar, inversorW, nascer }: {
  d: TelemetryRecord; avisos: Alert[]; nowSolar: boolean; inversorW: number; nascer: string | null;
}) {
  const w = d.p_ativa_total;
  const gerando = w > 100;
  const semDados = avisos.some((a) => a.id === "stale" && a.severity === "critical");
  const antiga = (d.delta_s ?? 0) > 900;

  const s = semDados ? { icone: <WifiOff size={34} />, cor: "text-red-300 bg-red-500/15", titulo: "Sem notícias da usina", texto: "O painel não está recebendo dados do inversor. Veja o aviso abaixo." }
    : d.status_code === 3 ? { icone: <XCircle size={34} />, cor: "text-red-300 bg-red-500/15", titulo: "O inversor está com defeito", texto: "A usina precisa de atenção. Veja o aviso abaixo." }
    : gerando && !antiga ? {
        icone: w >= inversorW * 0.25 ? <Sun size={34} /> : <CloudSun size={34} />,
        cor: "text-solar-400 bg-solar-500/15",
        titulo: w >= inversorW * 0.6 ? "Gerando muita energia agora" : w >= inversorW * 0.25 ? "Gerando bem agora" : "Gerando pouca energia agora",
        texto: w >= inversorW * 0.25 ? comparacao(w) : `${comparacao(w)} É normal com nuvens, no começo da manhã e no fim da tarde.`,
      }
    : nowSolar ? { icone: <CloudSun size={34} />, cor: "text-slate-300 bg-slate-800", titulo: "Esperando o sol", texto: "Ainda não há sol suficiente para gerar. A usina começa sozinha." }
    : { icone: <Moon size={34} />, cor: "text-sky-300 bg-sky-500/15", titulo: "A usina está descansando",
        texto: `De noite não há geração, e isso é normal. Ela volta sozinha ao amanhecer${nascer ? `, por volta das ${nascer}` : ""}.` };

  const mostraPotencia = gerando && !semDados && !antiga;

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-xl p-5 md:p-6 grid grid-cols-1 lg:grid-cols-2 gap-6 items-center">
      <div className="flex items-start gap-4">
        <span className={`shrink-0 w-16 h-16 rounded-full flex items-center justify-center ${s.cor}`}>{s.icone}</span>
        <div className="min-w-0" aria-live="polite">
          <h2 className="text-xl md:text-2xl font-bold text-white">{s.titulo}</h2>
          {mostraPotencia && (
            <p className="text-4xl font-bold text-solar-400 mt-1">
              {num(w / 1000, 1)}<span className="text-lg font-normal text-slate-400 ml-1.5">kW</span>
            </p>
          )}
          <p className="text-sm md:text-base text-slate-300 mt-1">{s.texto}</p>
        </div>
      </div>
      <EnergyFlow gerando={mostraPotencia} />
    </section>
  );
}

// ─── Saúde do sistema ────────────────────────────────────────────────────────

function Saude({ d, avisos }: { d: TelemetryRecord; avisos: Alert[] }) {
  const tem = (...ids: string[]) => avisos.find((a) => ids.some((id) => a.id.startsWith(id)));
  const antiga = (d.delta_s ?? 0) > 900;
  const semDados = tem("stale")?.severity === "critical";
  const ok = (texto: string, soGerando = false) =>
    semDados ? "Sem informação"
    : soGerando && (antiga || d.p_ativa_total <= 100) ? "Conferida só durante a geração"
    : texto;
  const itens = [
    { nome: "Comunicação com o inversor", ok: antiga ? "Em pausa até o amanhecer" : "Funcionando", aviso: tem("stale") },
    { nome: "Funcionamento do inversor",  ok: ok("Sem defeitos"), aviso: tem("fault", "pf_low") },
    { nome: "Temperatura do inversor",    ok: ok(antiga ? "Normal" : `Normal (${num(d.temp_inversor)} °C)`), aviso: tem("temp") },
    { nome: "Energia da rua",             ok: ok("Normal", true), aviso: tem("v_grid", "freq") },
    { nome: "Ligação das placas",         ok: ok("Normal", true), aviso: tem("mppt", "string", "i_pv") },
  ];
  const ruins = itens.filter((i) => i.aviso).length;
  const grave = itens.some((i) => i.aviso?.severity === "critical");

  return (
    <Painel titulo="Está tudo bem com o sistema?"
      nota={grave ? "Não. Há um problema que precisa de ação." : ruins === 0 ? "Sim, nada precisa da sua atenção agora." : ruins === 1 ? "Quase tudo. Há 1 ponto para conferir." : `Há ${ruins} pontos para conferir.`}>
      <ul className="divide-y divide-slate-800">
        {itens.map((i) => {
          const critico = i.aviso?.severity === "critical";
          return (
            <li key={i.nome} className="flex items-center gap-3 py-2.5 text-sm">
              {!i.aviso ? <CheckCircle2 size={20} className={`shrink-0 ${semDados ? "text-slate-600" : "text-emerald-400"}`} />
                : critico ? <XCircle size={20} className="text-red-400 shrink-0" />
                : <AlertTriangle size={20} className="text-amber-400 shrink-0" />}
              <span className="text-slate-200 flex-1">{i.nome}</span>
              <span className={`text-right ${!i.aviso ? "text-slate-400" : critico ? "text-red-300" : "text-amber-300"}`}>
                {!i.aviso ? i.ok : critico ? "Precisa de ação" : "Vale conferir"}
              </span>
            </li>
          );
        })}
      </ul>
    </Painel>
  );
}

// ─── Gráficos ────────────────────────────────────────────────────────────────

function GraficoHoje({ dados }: { dados: TelemetryRecord[] }) {
  const pontos = useMemo(() => dados.map((r) => ({
    min: Number(r.timestamp.slice(11, 13)) * 60 + Number(r.timestamp.slice(14, 16)),
    kw: r.p_ativa_total / 1000,
  })), [dados]);
  const hora = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}`;

  if (pontos.length === 0) return <Vazio>A curva aparece quando o sol nascer.</Vazio>;
  const inicio = pontos[0].min;
  return (
    <>
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={pontos} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={COR.grade} />
        <XAxis dataKey="min" type="number" domain={[300, 1080]} ticks={[360, 540, 720, 900, 1080]} allowDataOverflow tickFormatter={hora} {...eixo} />
        <YAxis {...eixo} domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} tickFormatter={(v: number) => `${v} kW`} />
        <Tooltip {...dica} labelFormatter={(m: number) => `Às ${hora(m)}`} formatter={(v: number) => [`${num(v, 1)} kW`, "Gerando"]} />
        <Area dataKey="kw" stroke={COR.geradora} strokeWidth={2} fill={COR.geradora} fillOpacity={0.2} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
    {inicio > 480 && <p className="text-xs text-slate-400 mt-2">Hoje as medições começaram às {hora(inicio)}. A geração de antes disso não aparece na curva.</p>}
    </>
  );
}

function GraficoDias({ dias, previsto }: { dias: DiaGeracao[]; previsto?: number }) {
  if (dias.length === 0) return <Vazio>Ainda não há dias registrados.</Vazio>;
  return (
    <>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={dias.map((x) => ({ ...x, rotulo: diaCurto(x.dia) }))} margin={{ top: 8, right: 0, left: -20, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={COR.grade} />
          <XAxis dataKey="rotulo" {...eixo} minTickGap={12} />
          <YAxis {...eixo} domain={[0, 60]} ticks={[0, 20, 40, 60]} allowDataOverflow={false} />
          <Tooltip {...dica} formatter={(v: number) => [`${num(v, 1)} kWh`, "Gerou"]} />
          <Bar dataKey="kwh" fill={COR.geradora} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          {previsto && <ReferenceLine y={previsto} stroke={COR.neutro} strokeWidth={2} strokeDasharray="5 4" />}
        </BarChart>
      </ResponsiveContainer>
      {dias.length < 7 && <p className="text-xs text-slate-400 mt-2">O gráfico se completa com o passar dos dias.</p>}
    </>
  );
}

// ─── Contas de luz ───────────────────────────────────────────────────────────

function Contas({ f }: { f?: FaturasResumo }) {
  const ultimas = (f?.unidades ?? [])
    .map((u) => f!.faturas.filter((x) => x.uc === u.uc).at(-1))
    .filter((x) => x != null);

  return (
    <Painel titulo="Últimas contas de luz" nota="Quanto veio e quanto viria sem a energia solar.">
      {ultimas.length === 0 ? <Vazio>Nenhuma conta importada ainda.</Vazio> : (
        <ul className="space-y-4">
          {ultimas.map((c) => {
            const sem = c.valor_total + c.economia_rs;
            return (
              <li key={c.uc}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-slate-200">{c.cidade}, {mesCurto(c.referencia)}</span>
                  <span className="text-xl font-bold text-white">{reais(c.valor_total)}</span>
                </div>
                <div className="h-2 bg-emerald-500/40 rounded-full overflow-hidden mt-1.5">
                  <div className="h-full bg-slate-300" style={{ width: `${Math.min((c.valor_total / sem) * 100, 100)}%` }} />
                </div>
                <p className="text-xs text-slate-400 mt-1.5">
                  Sem o solar viria perto de {reais(sem)}. <span className="text-emerald-400">Você economizou {reais(c.economia_rs)}.</span>
                </p>
                {c.pago_cheio_kwh > 0 && (
                  <p className="text-xs text-amber-300 mt-1">Os créditos não cobriram tudo: {num(c.pago_cheio_kwh)} kWh foram pagos a preço cheio.</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-4"><Link href="/contas" className={link}>Ver todas as contas</Link></p>
    </Painel>
  );
}

// ─── Áreas recolhidas ────────────────────────────────────────────────────────

function Recolhido({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  const [aberto, setAberto] = useState(false);
  return (
    <section className="border border-slate-800 rounded-xl">
      <h2>
        <button type="button" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}
          className="w-full flex items-center justify-between gap-3 px-4 md:px-5 py-4 text-sm font-semibold text-slate-200 hover:text-white text-left">
          {titulo}
          <ChevronDown size={18} className={`shrink-0 transition-transform ${aberto ? "rotate-180" : ""}`} />
        </button>
      </h2>
      {aberto && <div className="px-4 md:px-5 pb-5">{children}</div>}
    </section>
  );
}

const PALAVRAS = [
  ["kW (quilowatt)", "A força da geração neste instante, como a velocidade de um carro."],
  ["kWh (quilowatt-hora)", "A quantidade de energia gerada ou usada, como a distância percorrida. É o que aparece na conta de luz."],
  ["Inversor", "O aparelho na parede que transforma a energia das placas na energia das tomadas."],
  ["Crédito", "A energia que sobra vai para a rede da Energisa e abate o consumo depois, inclusive em outra casa sua."],
  ["Esperado", "A média prevista no projeto da usina. Dias de chuva ficam abaixo e dias de sol forte ficam acima."],
];

function Glossario() {
  return (
    <dl className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
      {PALAVRAS.map(([nome, texto]) => (
        <div key={nome}>
          <dt className="font-semibold text-white">{nome}</dt>
          <dd className="text-slate-300 mt-0.5">{texto}</dd>
        </div>
      ))}
    </dl>
  );
}
