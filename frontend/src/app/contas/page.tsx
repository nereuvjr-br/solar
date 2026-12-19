// src/app/contas/page.tsx — Contas de luz das casas: consumo, créditos e economia
"use client";

import { useRef, useState } from "react";
import useSWR from "swr";
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { Upload } from "lucide-react";
import { api } from "@/lib/api";
import { mesCurto, num, reais } from "@/lib/format";
import { COR, Indicador, Painel, Vazio, dica, eixo, emKwh, legenda } from "@/components/charts";
import { Button } from "@/components/ui/Button";
import type { Fatura, FaturasResumo } from "@/types/telemetry";

const COBRANCAS = [
  { chave: "energia_rs",   nome: "Energia sem crédito", cor: COR.recebedora },
  { chave: "ajuste_gd_rs", nome: "Taxa dos fios (GD II)", cor: COR.geradora },
  { chave: "cip_rs",       nome: "Iluminação pública",    cor: COR.sobra },
  { chave: "encargos_rs",  nome: "Juros e multa",         cor: COR.neutro },
] as const;

export default function ContasPage() {
  const { data, error, isLoading, mutate } = useSWR("faturas", api.faturas);

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1400px] mx-auto">
      <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Contas de luz</h1>
          <p className="text-sm text-slate-400 mt-0.5">Consumo, créditos e economia das casas, direto das faturas da Energisa</p>
        </div>
        <Importador aoTerminar={() => mutate()} />
      </header>

      {isLoading && <Vazio>Carregando faturas…</Vazio>}
      {error && <Vazio>Não foi possível carregar as faturas. Recarregue a página ou entre novamente.</Vazio>}
      {data && data.faturas.length === 0 && (
        <Vazio>Nenhuma fatura importada. Baixe os PDFs no site da Energisa e use “Importar faturas”.</Vazio>
      )}
      {data && data.faturas.length > 0 && <Conteudo r={data} />}
    </div>
  );
}

function Importador({ aoTerminar }: { aoTerminar: () => void }) {
  const campo = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string }[]>([]);

  const enviar = async (arquivos: File[]) => {
    setOcupado(true);
    const linhas: { ok: boolean; texto: string }[] = [];
    for (const a of arquivos) {
      try {
        const f = await api.importarFatura(a);
        linhas.push({ ok: true, texto: `${f.cidade}, ${mesCurto(f.referencia)}: ${f.nova ? "importada" : "atualizada"}` });
      } catch (e) {
        linhas.push({ ok: false, texto: `${a.name}: ${e instanceof Error ? e.message : "falhou"}` });
      }
      setResultado([...linhas]);
    }
    setOcupado(false);
    if (campo.current) campo.current.value = "";
    aoTerminar();
  };

  return (
    <div className="sm:text-right">
      <input
        ref={campo} type="file" accept="application/pdf" multiple hidden
        onChange={(e) => { const l = Array.from(e.target.files ?? []); if (l.length) enviar(l); }}
      />
      <Button onClick={() => campo.current?.click()} loading={ocupado} icon={<Upload size={14} />}>
        Importar faturas
      </Button>
      {resultado.length > 0 && (
        <ul className="mt-2 text-xs space-y-0.5" aria-live="polite">
          {resultado.map((l, i) => (
            <li key={i} className={l.ok ? "text-slate-300" : "text-red-300"}>{l.texto}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Conteudo({ r }: { r: FaturasResumo }) {
  const t = r.totais;
  const geradora = r.unidades.find((u) => u.papel === "geradora");
  const recebedora = r.unidades.find((u) => u.papel === "recebedora");
  const nomeG = geradora?.cidade ?? "Geradora";
  const nomeR = recebedora?.cidade ?? "Recebedora";
  const periodo = t.meses.length ? `${mesCurto(t.meses[0])} a ${mesCurto(t.meses[t.meses.length - 1])}` : "";
  const falta = t.consumo_kwh - t.injetado_kwh;

  const refs = [...new Set(r.historico.map((h) => h.referencia))].sort().slice(-13);
  const consumo = refs.map((ref) => ({
    mes: mesCurto(ref),
    g: r.historico.find((h) => h.referencia === ref && h.uc === geradora?.uc)?.kwh,
    r: r.historico.find((h) => h.referencia === ref && h.uc === recebedora?.uc)?.kwh,
  }));

  const fg = r.faturas.filter((f) => f.papel === "geradora");
  const fr = r.faturas.filter((f) => f.papel === "recebedora");
  const injecao = fg.map((f) => ({
    mes: mesCurto(f.referencia), casa: f.compensado_kwh, sobra: f.sobra_kwh, consumo: f.consumo_kwh,
  }));
  const creditos = fr.map((f) => ({
    mes: mesCurto(f.referencia), recebido: f.recebido_kwh, consumo: f.consumo_kwh, saldo: f.saldo_kwh,
  }));
  const tetoRs = Math.ceil(Math.max(...r.faturas.map((f) => f.valor_total)) / 100) * 100;
  const ultimo = fr[fr.length - 1];

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Indicador rotulo="Economia com o solar" valor={reais(t.economia_rs)} cor="text-emerald-400"
          nota={`${periodo}, já sem a taxa dos fios`} />
        <Indicador rotulo="Total pago" valor={reais(t.pago_rs)}
          nota={`Sem o solar seriam cerca de ${reais(t.pago_rs + t.economia_rs)}`} />
        <Indicador rotulo={falta > 0 ? "Faltou gerar" : "Sobrou"} valor={num(Math.abs(falta))} unidade="kWh"
          cor={falta > 0 ? "text-amber-400" : "text-emerald-400"}
          nota={`${num(t.injetado_kwh)} enviados contra ${num(t.consumo_kwh)} puxados da rede`} />
        <Indicador rotulo="Créditos guardados" valor={num(r.saldo_atual_kwh)} unidade="kWh"
          cor={r.saldo_atual_kwh > 0 ? "text-white" : "text-amber-400"}
          nota={r.saldo_atual_kwh > 0 ? "Disponíveis para os próximos meses" : "Sem reserva: o que faltar será pago a preço cheio"} />
      </div>

      {ultimo && ultimo.pago_cheio_kwh > 0 && (
        <div className="border border-amber-500/30 bg-amber-500/10 rounded-xl px-4 py-3 text-sm text-amber-100">
          Em {mesCurto(ultimo.referencia)}, {nomeR} pagou {num(ultimo.pago_cheio_kwh)} kWh a preço cheio porque os créditos não cobriram o consumo.
        </div>
      )}

      <Painel titulo="Consumo puxado da rede por casa"
        nota={`O consumo de ${nomeG} é maior do que aparece aqui: o que a casa usa direto das placas não passa pelo relógio.`}>
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={consumo} barGap={2} margin={{ top: 8, right: 0, left: -10, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={COR.grade} />
            <XAxis dataKey="mes" {...eixo} minTickGap={8} />
            <YAxis {...eixo} />
            <Tooltip {...dica} formatter={emKwh} />
            <Legend {...legenda} />
            <Bar dataKey="g" name={nomeG} fill={COR.geradora} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
            <Bar dataKey="r" name={nomeR} fill={COR.recebedora} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </Painel>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Painel titulo={`${nomeG}: energia enviada à rede`} nota={`Ficou na casa ou sobrou para ${nomeR}, comparado ao que a casa puxou.`}>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={injecao} barGap={2} margin={{ top: 8, right: 0, left: -10, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={COR.grade} />
              <XAxis dataKey="mes" {...eixo} />
              <YAxis {...eixo} />
              <Tooltip {...dica} formatter={emKwh} />
              <Legend {...legenda} />
              <Bar dataKey="casa" stackId="inj" name="Abateu a própria conta" fill={COR.geradora} stroke={COR.fundo} maxBarSize={32} isAnimationActive={false} />
              <Bar dataKey="sobra" stackId="inj" name={`Sobra para ${nomeR}`} fill={COR.sobra} stroke={COR.fundo} radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false} />
              <Bar dataKey="consumo" name="Puxado da rede" fill={COR.neutro} radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </Painel>

        <Painel titulo={`${nomeR}: créditos e estoque`} nota="Quando o consumo passa do crédito recebido, o estoque cai.">
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={creditos} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={COR.grade} />
              <XAxis dataKey="mes" {...eixo} />
              <YAxis {...eixo} />
              <Tooltip {...dica} formatter={emKwh} />
              <Legend {...legenda} />
              <Line dataKey="consumo" name="Consumo" stroke={COR.recebedora} strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
              <Line dataKey="recebido" name="Crédito recebido" stroke={COR.sobra} strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
              <Line dataKey="saldo" name="Estoque no fim do mês" stroke={COR.neutro} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 4 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </Painel>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {[{ nome: nomeG, l: fg }, { nome: nomeR, l: fr }].map(({ nome, l }) => l.length > 0 && (
          <Painel key={nome} titulo={`${nome}: o que compõe a conta`}>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={l.map((f) => ({ ...f, mes: mesCurto(f.referencia) }))} margin={{ top: 8, right: 0, left: -10, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={COR.grade} />
                <XAxis dataKey="mes" {...eixo} />
                <YAxis {...eixo} domain={[0, tetoRs]} tickCount={tetoRs / 100 + 1} interval={0} />
                <Tooltip {...dica} formatter={(v: number) => reais(v)} />
                <Legend {...legenda} />
                {COBRANCAS.filter((c) => l.some((f) => f[c.chave] > 0)).map((c) => (
                  <Bar key={c.chave} dataKey={c.chave} stackId="rs" name={c.nome} fill={c.cor} stroke={COR.fundo} maxBarSize={36} isAnimationActive={false} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </Painel>
        ))}
      </div>

      <Painel titulo="Todas as faturas" nota="“Geração” e “uso direto” aparecem quando o monitoramento cobre o ciclo inteiro da fatura.">
        <Tabela faturas={[...r.faturas].reverse()} />
      </Painel>
    </>
  );
}

const COLUNAS: [string, (f: Fatura) => string][] = [
  ["Consumo",     (f) => num(f.consumo_kwh)],
  ["Enviado",     (f) => num(f.injetado_kwh)],
  ["Abatido",     (f) => num(f.compensado_kwh)],
  ["Preço cheio", (f) => num(f.pago_cheio_kwh)],
  ["Recebido",    (f) => num(f.recebido_kwh)],
  ["Estoque",     (f) => num(f.saldo_kwh)],
  ["Geração",     (f) => num(f.geracao_kwh)],
  ["Uso direto",  (f) => num(f.autoconsumo_kwh)],
  ["Economia",    (f) => reais(f.economia_rs)],
  ["Valor",       (f) => reais(f.valor_total)],
];

function Tabela({ faturas }: { faturas: Fatura[] }) {
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums whitespace-nowrap">
          <thead>
            <tr className="text-xs text-slate-400 border-b border-slate-800">
              <th className="text-left font-medium py-2 pr-4">Mês</th>
              <th className="text-left font-medium py-2 pr-4">Casa</th>
              {COLUNAS.map(([n]) => <th key={n} className="text-right font-medium py-2 pl-4">{n}</th>)}
            </tr>
          </thead>
          <tbody>
            {faturas.map((f) => (
              <tr key={f.uc + f.referencia} className="border-b border-slate-800/60 last:border-0">
                <td className="py-2 pr-4 text-slate-200">{mesCurto(f.referencia)}</td>
                <td className="py-2 pr-4 text-slate-300">{f.cidade}</td>
                {COLUNAS.map(([n, v]) => <td key={n} className="py-2 pl-4 text-right text-slate-200">{v(f)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-400 mt-3">Energia em kWh.</p>
    </>
  );
}
