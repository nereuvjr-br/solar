// src/app/contas/page.tsx — Contas de luz explicadas mês a mês
"use client";

import Link from "next/link";
import useSWR from "swr";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDown, ArrowUp } from "lucide-react";
import { api } from "@/lib/api";
import { composicao, porMes, type MesContas } from "@/lib/faturas";
import { dataBR, diaCurto, hojeISO, mesCurto, mesLongo, num, reais } from "@/lib/format";
import { COR, Indicador, Painel, Vazio, dica, eixo, legenda } from "@/components/charts";
import { ImportarFaturas } from "@/components/ImportarFaturas";
import { Glossario, Recolhido } from "@/components/Recolhido";
import type { Fatura, FaturasResumo } from "@/types/telemetry";

export default function ContasPage() {
  const { data, error, isLoading, mutate } = useSWR("faturas", api.faturas);

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1200px] mx-auto">
      <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Contas de luz</h1>
          <p className="text-sm text-slate-400 mt-0.5">Quanto você pagou, quanto economizou e por quê</p>
        </div>
        <ImportarFaturas aoTerminar={() => mutate()} />
      </header>

      {isLoading && <Vazio>Carregando as contas…</Vazio>}
      {error && <Vazio>Não foi possível carregar as contas. Recarregue a página ou entre novamente.</Vazio>}
      {data && data.faturas.length === 0 && (
        <Vazio>Nenhuma conta importada. Baixe os PDFs no site da Energisa e use “Importar contas em PDF”.</Vazio>
      )}
      {data && data.faturas.length > 0 && <Conteudo r={data} />}
    </div>
  );
}

function Conteudo({ r }: { r: FaturasResumo }) {
  const meses = porMes(r);
  const completos = meses.filter((m) => m.completo);
  const t = r.totais;

  return (
    <>
      <UltimoMes atual={completos[0] ?? meses[0]} anterior={completos[1]} />

      {completos.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Indicador rotulo={`Economia em ${completos.length} ${completos.length === 1 ? "mês" : "meses"}`} valor={reais(t.economia_rs)} cor="text-emerald-400"
            nota={`Em média, ${reais(t.economia_rs / completos.length)} por mês.`} />
          <Indicador rotulo="Total pago no período" valor={reais(t.pago_rs)}
            nota={`Sem o solar seriam ${reais(t.pago_rs + t.economia_rs)}.`} />
          <Indicador rotulo="Créditos guardados" valor={num(r.saldo_atual_kwh)} unidade="kWh"
            cor={r.saldo_atual_kwh > 0 ? "text-white" : "text-amber-400"}
            nota={r.saldo_atual_kwh > 0 ? "Vão abater as próximas contas." : "A reserva acabou. O que faltar no próximo mês será pago a preço cheio."} />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Painel titulo="Pago e economizado em cada mês" nota="A barra inteira é quanto viria sem o solar." className="lg:col-span-2">
          <GraficoMeses meses={[...completos].reverse()} />
        </Painel>
        <Vencimentos faturas={r.faturas} />
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 pt-2">
          <h2 className="text-lg font-bold">Mês a mês</h2>
          <Link href="/completo#faturas" className="text-sm text-slate-200 underline underline-offset-2 hover:text-white">
            Ver todas em uma tabela
          </Link>
        </div>
        {meses.map((m, i) => <Mes key={m.ref} m={m} r={r} aberto={i === 0} />)}
      </section>

      <Recolhido titulo="O que significam essas palavras?">
        <Glossario palavras={[
          ["Crédito", "A energia que as placas mandam para a rua volta como desconto na conta, inclusive na outra casa."],
          ["Preço cheio", "O que se paga por kWh quando não há crédito para abater."],
          ["Taxa pelo uso dos fios", "Quem gera a própria energia paga uma parte do uso da rede, definida em lei. Por isso o crédito não zera a conta."],
          ["Iluminação pública", "Taxa da prefeitura. Vem em toda conta e o solar não reduz."],
          ["Economia", "O desconto dos créditos menos a taxa dos fios. Não inclui a energia usada direto das placas durante o dia, então a economia real é maior."],
        ]} />
      </Recolhido>
    </>
  );
}

// ─── Último mês ──────────────────────────────────────────────────────────────

function UltimoMes({ atual, anterior }: { atual: MesContas; anterior?: MesContas }) {
  const dif = anterior ? atual.pago - anterior.pago : 0;
  return (
    <section className="bg-slate-900 border border-slate-800 rounded-xl p-5 md:p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div>
        <p className="text-sm text-slate-300">
          Contas de {mesLongo(atual.ref)}{atual.faturas.length > 1 ? ", somando as casas" : ""}
        </p>
        <p className="text-4xl font-bold text-white mt-1">{reais(atual.pago)}</p>
        <p className="text-base text-emerald-400 mt-2">O solar evitou {reais(atual.economia)} neste mês.</p>
        <Proporcao pago={atual.pago} total={atual.semSolar} />
        <p className="text-sm text-slate-400 mt-2">Sem ele, as contas somariam {reais(atual.semSolar)}.</p>
      </div>
      {anterior && (
        <div className="lg:border-l lg:border-slate-800 lg:pl-6">
          <h2 className="text-sm font-semibold text-white">
            {Math.abs(dif) < 5 ? `Quase igual a ${mesLongo(anterior.ref)}`
              : `${reais(Math.abs(dif))} a ${dif > 0 ? "mais" : "menos"} que em ${mesLongo(anterior.ref)}`}
          </h2>
          <p className="text-sm text-slate-400 mt-1">O que mudou:</p>
          <ul className="mt-2 space-y-2.5">
            <Mudanca nome="Energia que as placas mandaram para a rede" a={anterior.injetado} b={atual.injetado} subirEBom />
            <Mudanca nome="Energia que as casas puxaram da rede" a={anterior.consumo} b={atual.consumo} />
            <Mudanca nome="Energia sem crédito, paga a preço cheio" a={anterior.semCredito} b={atual.semCredito} />
          </ul>
        </div>
      )}
    </section>
  );
}

function Mudanca({ nome, a, b, subirEBom = false }: { nome: string; a: number; b: number; subirEBom?: boolean }) {
  const dif = b - a;
  const cor = dif === 0 ? "text-slate-400" : dif > 0 === subirEBom ? "text-emerald-400" : "text-amber-400";
  return (
    <li className="flex items-start gap-2.5 text-sm">
      <span className={`mt-0.5 shrink-0 ${cor}`}>
        {dif === 0 ? <span className="block w-[18px] text-center">=</span> : dif > 0 ? <ArrowUp size={18} /> : <ArrowDown size={18} />}
      </span>
      <span className="text-slate-200">
        {nome}
        <span className="block text-slate-400">de {num(a)} para {num(b)} kWh</span>
      </span>
    </li>
  );
}

function Proporcao({ pago, total }: { pago: number; total: number }) {
  return (
    <span className="block h-2 bg-emerald-500/50 rounded-full overflow-hidden mt-2" aria-hidden>
      <span className="block h-full bg-slate-300" style={{ width: `${total > 0 ? Math.min((pago / total) * 100, 100) : 0}%` }} />
    </span>
  );
}

// ─── Gráfico e vencimentos ───────────────────────────────────────────────────

function GraficoMeses({ meses }: { meses: MesContas[] }) {
  if (meses.length === 0) return <Vazio>Importe a conta de todas as casas do mesmo mês para comparar.</Vazio>;
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={meses.map((m) => ({ mes: mesCurto(m.ref), pago: m.pago, economia: m.economia }))}
        margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={COR.grade} />
        <XAxis dataKey="mes" {...eixo} />
        <YAxis {...eixo} tickFormatter={(v: number) => `R$ ${num(v)}`} width={64} />
        <Tooltip {...dica} formatter={(v: number) => reais(v)} />
        <Legend {...legenda} />
        <Bar dataKey="pago" stackId="a" name="Você pagou" fill={COR.neutro} stroke={COR.fundo} maxBarSize={44} isAnimationActive={false} />
        <Bar dataKey="economia" stackId="a" name="O solar evitou" fill={COR.sobra} stroke={COR.fundo} radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

function Vencimentos({ faturas }: { faturas: Fatura[] }) {
  const hoje = hojeISO();
  const proximos = faturas.filter((f) => f.vencimento >= hoje).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const dias = (v: string) => Math.round((Date.parse(v) - Date.parse(hoje)) / 86_400_000);
  return (
    <Painel titulo="Próximos vencimentos" nota="O painel não sabe quais contas já foram pagas.">
      {proximos.length === 0 ? <p className="text-sm text-slate-400">Nenhuma conta a vencer entre as importadas.</p> : (
        <ul className="divide-y divide-slate-800">
          {proximos.map((f) => {
            const n = dias(f.vencimento);
            return (
              <li key={f.uc + f.referencia} className="py-2.5 flex items-baseline justify-between gap-3 text-sm">
                <span className="text-slate-200">
                  {f.cidade}
                  <span className={`block text-xs ${n <= 5 ? "text-amber-300" : "text-slate-400"}`}>
                    {diaCurto(f.vencimento)}, {n === 0 ? "hoje" : n === 1 ? "amanhã" : `em ${n} dias`}
                  </span>
                </span>
                <span className="font-semibold text-white">{reais(f.valor_total)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Painel>
  );
}

// ─── Mês a mês ───────────────────────────────────────────────────────────────

function Mes({ m, r, aberto }: { m: MesContas; r: FaturasResumo; aberto: boolean }) {
  return (
    <Recolhido aberto={aberto} titulo={
      <span className="grid grid-cols-2 md:grid-cols-[150px_1fr_130px_170px] items-center gap-x-4 gap-y-1">
        <span className="text-base first-letter:uppercase inline-block">{mesLongo(m.ref)}</span>
        <span className="hidden md:block"><Proporcao pago={m.pago} total={m.semSolar} /></span>
        <span className="text-base text-white text-right">{reais(m.pago)}</span>
        <span className="col-span-2 md:col-span-1 text-sm font-normal text-emerald-400 md:text-right">Economia {reais(m.economia)}</span>
      </span>
    }>
      {!m.completo && <p className="text-sm text-slate-400 mb-3">Falta importar a conta de uma das casas neste mês.</p>}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {m.faturas.map((f) => <Conta key={f.uc} f={f} r={r} />)}
      </div>
    </Recolhido>
  );
}

function Conta({ f, r }: { f: Fatura; r: FaturasResumo }) {
  const outra = r.unidades.find((u) => u.papel === "recebedora")?.cidade ?? "outra casa";
  const historia: string[] = [
    `A casa puxou ${num(f.consumo_kwh)} kWh da rede${f.dias ? ` em ${f.dias} dias, cerca de ${num(f.consumo_kwh / f.dias)} por dia` : ""}.`,
  ];
  if (f.papel === "geradora") {
    historia.push(`As placas mandaram ${num(f.injetado_kwh)} kWh para a rede: ${num(f.compensado_kwh)} abateram esta conta${f.sobra_kwh ? ` e ${num(f.sobra_kwh)} foram para ${outra}` : ""}.`);
  } else {
    historia.push(`Os créditos abateram ${num(f.compensado_kwh)} kWh${f.recebido_kwh != null ? `. Neste mês chegaram ${num(f.recebido_kwh)} novos e sobraram ${num(f.saldo_kwh)} guardados` : ""}.`);
  }
  if (f.autoconsumo_kwh != null) historia.push(`Durante o dia, a casa usou mais ${num(f.autoconsumo_kwh)} kWh direto das placas, sem pagar nada por eles.`);

  return (
    <article className="bg-slate-800/40 border border-slate-800 rounded-lg p-4 min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <h4 className="font-semibold text-white">{f.cidade}</h4>
        <p className="text-xs text-slate-400">Vence em {dataBR(f.vencimento)}</p>
      </div>

      <ul className="mt-2 space-y-1 text-sm text-slate-300">
        {historia.map((h) => <li key={h}>{h}</li>)}
      </ul>
      {f.pago_cheio_kwh > 0 && (
        <p className="mt-2 text-sm text-amber-300">Faltou crédito para {num(f.pago_cheio_kwh)} kWh, pagos a preço cheio.</p>
      )}

      <table className="w-full mt-4 text-sm">
        <caption className="text-left text-xs text-slate-400 pb-1">Como se chegou ao valor</caption>
        <tbody>
          {composicao(f).map((p) => (
            <tr key={p.nome} className="border-t border-slate-700/60 align-top">
              <td className="py-2 pr-3 text-slate-200">{p.nome}<span className="block text-xs text-slate-400">{p.nota}</span></td>
              <td className={`py-2 text-right tabular-nums whitespace-nowrap ${p.valor < 0 ? "text-emerald-400" : "text-slate-200"}`}>
                {p.valor < 0 ? `− ${reais(-p.valor)}` : reais(p.valor)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-slate-600">
            <th className="py-2 text-left text-white">Total da conta</th>
            <td className="py-2 text-right text-base font-bold text-white tabular-nums">{reais(f.valor_total)}</td>
          </tr>
        </tfoot>
      </table>
    </article>
  );
}
