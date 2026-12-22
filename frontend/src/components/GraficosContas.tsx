// src/components/GraficosContas.tsx — Gráficos de energia, créditos e custos das casas
"use client";

import { memo } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { COR, Painel, dica, eixo, emKwh, legenda } from "@/components/charts";
import { mesCurto, num, reais } from "@/lib/format";
import type { FaturasResumo } from "@/types/telemetry";

const COBRANCAS = [
  { chave: "energia_rs",   nome: "Energia não coberta pelos créditos", cor: COR.recebedora },
  { chave: "ajuste_gd_rs", nome: "Taxa dos fios",      cor: COR.geradora },
  { chave: "cip_rs",       nome: "Iluminação pública", cor: COR.sobra },
  { chave: "encargos_rs",  nome: "Juros e multa",      cor: COR.neutro },
  { chave: "outros_rs",    nome: "Outras cobranças",   cor: COR.outras },
] as const;

const margem = { top: 8, right: 8, left: -10, bottom: 0 };

export const GraficosContas = memo(function GraficosContas({ r }: { r: FaturasResumo }) {
  const geradora = r.unidades.find((u) => u.papel === "geradora");
  const recebedora = r.unidades.find((u) => u.papel === "recebedora");
  const nomeG = geradora?.cidade ?? "Geradora";
  const nomeR = recebedora?.cidade ?? "Recebedora";
  const fg = r.faturas.filter((f) => f.papel === "geradora");
  const fr = r.faturas.filter((f) => f.papel === "recebedora");

  const refs = [...new Set(r.historico.map((h) => h.referencia))].sort().slice(-13);
  const kwh = (ref: string, uc?: string) => r.historico.find((h) => h.referencia === ref && h.uc === uc)?.kwh;
  const consumo = refs.map((ref) => ({ mes: mesCurto(ref), g: kwh(ref, geradora?.uc), r: kwh(ref, recebedora?.uc) }));
  const injecao = fg.map((f) => ({ mes: mesCurto(f.referencia), casa: f.compensado_kwh, sobra: f.sobra_kwh, consumo: f.consumo_kwh }));
  const creditos = fr.map((f) => ({ mes: mesCurto(f.referencia), recebido: f.recebido_kwh, consumo: f.consumo_kwh, saldo: f.saldo_kwh }));
  const teto = Math.ceil(Math.max(...r.faturas.map((f) => f.valor_total)) / 100) * 100;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      <Painel titulo="Energia puxada da rede por casa" className="xl:col-span-2"
        nota={`O consumo de ${nomeG} é maior do que aparece aqui: o que a casa usa direto das placas não passa pelo relógio.`}>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={consumo} barGap={2} margin={margem}>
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

      {fg.length > 0 && (
        <Painel titulo={`${nomeG}: energia enviada à rede`} nota={`O que abateu a própria conta e o que sobrou para ${nomeR}, ao lado do que a casa puxou.`}>
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={injecao} barGap={2} margin={margem}>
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
      )}

      {fr.length > 0 && (
        <Painel titulo={`${nomeR}: créditos e reserva`} nota="Quando o consumo passa do crédito recebido, a reserva cai.">
          <ResponsiveContainer width="100%" height={250}>
            <LineChart data={creditos} margin={margem}>
              <CartesianGrid vertical={false} stroke={COR.grade} />
              <XAxis dataKey="mes" {...eixo} />
              <YAxis {...eixo} />
              <Tooltip {...dica} formatter={emKwh} />
              <Legend {...legenda} />
              <Line dataKey="consumo" name="Consumo" stroke={COR.recebedora} strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
              <Line dataKey="recebido" name="Crédito recebido" stroke={COR.sobra} strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
              <Line dataKey="saldo" name="Reserva no fim do mês" stroke={COR.neutro} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 4 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </Painel>
      )}

      {[{ nome: nomeG, l: fg }, { nome: nomeR, l: fr }].map(({ nome, l }) => l.length > 0 && (
        <Painel key={nome} titulo={`${nome}: do que é feita a conta`}>
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={l.map((f) => ({ ...f, mes: mesCurto(f.referencia) }))} margin={{ ...margem, left: 0 }}>
              <CartesianGrid vertical={false} stroke={COR.grade} />
              <XAxis dataKey="mes" {...eixo} />
              <YAxis {...eixo} domain={[0, teto]} tickCount={teto / 100 + 1} interval={0} width={56} tickFormatter={(v: number) => `R$ ${num(v)}`} />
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
  );
});
