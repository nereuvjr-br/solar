// src/app/usina/page.tsx — Desempenho da usina, diagnóstico e simulador
"use client";

import { useState } from "react";
import useSWR from "swr";
import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { api } from "@/lib/api";
import { dataBR, num, reais } from "@/lib/format";
import { simulador } from "@/lib/simulador";
import { COR, Indicador, Painel, Vazio, dica, eixo, emKwh } from "@/components/charts";
import type { FaturasResumo, Usina } from "@/types/telemetry";

export default function UsinaPage() {
  const { data: u, error } = useSWR("usina", api.usina, { refreshInterval: 300_000 });
  const { data: f } = useSWR("faturas", api.faturas);

  if (error) return <Vazio>Não foi possível carregar os dados da usina.</Vazio>;
  if (!u) return <Vazio>Carregando…</Vazio>;

  const abaixo = (u.desempenho_pct ?? 100) < 95;

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1400px] mx-auto">
      <header>
        <h1 className="text-xl font-bold">Usina</h1>
        <p className="text-sm text-slate-400 mt-0.5">
          {u.placas} placas de {u.placa_wp} W ({num(u.kwp, 2)} kWp), inversor de {num(u.inversor_w / 1000)} kW, ligada em {dataBR(u.inicio)}
        </p>
      </header>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Indicador rotulo="Gerado em relação ao projeto" valor={num(u.desempenho_pct, 1)} unidade="%"
          cor={abaixo ? "text-amber-400" : "text-emerald-400"} progresso={u.desempenho_pct}
          nota={`${u.dias} dias de operação`} />
        <Indicador rotulo="Total gerado" valor={num(u.e_total_kwh)} unidade="kWh" nota={`Previsto: ${num(u.previsto_total_kwh)} kWh`} />
        <Indicador rotulo="Média por mês" valor={num(u.media_mes_kwh)} unidade="kWh" nota={`Previsto: ${num(u.previsto_mes_kwh)} kWh`} />
        <Indicador rotulo="Deixou de gerar" valor={num(u.perda_total_kwh)} unidade="kWh"
          nota={`Cerca de ${num(u.perda_mes_kwh)} kWh por mês`} />
      </div>

      <Diagnostico u={u} />
      <Simulador u={u} f={f} />
    </div>
  );
}

function Diagnostico({ u }: { u: Usina }) {
  const { vazia, i_max_a, amostras } = u.entradas;
  if (!amostras) {
    return (
      <Painel titulo="Entradas do inversor">
        <p className="text-sm text-slate-300">Sem leituras com sol nos últimos 3 dias. O diagnóstico volta quando houver geração.</p>
      </Painel>
    );
  }
  if (!vazia) {
    return (
      <Painel titulo="Entradas do inversor">
        <p className="text-sm text-slate-200 flex gap-2">
          <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
          PV1 e PV2 estão recebendo energia. Corrente máxima nos últimos 3 dias: {num(i_max_a, 1)} A de {num(u.i_max_mppt_a)} A.
        </p>
      </Painel>
    );
  }
  const { ganhoPct, ganhoLigacao, maximo } = simulador(u);
  const passos = [
    `Mande lavar as placas, cedo, enquanto estão frias. Compare a corrente ao meio-dia, com céu limpo, antes e depois. Ela para em ${num(u.i_max_mppt_a)} A, o limite: se subir perto de 2 A, ou passar a ficar mais tempo nesse valor, era sujeira.`,
    "Peça ao instalador para ligar uma string em cada entrada (PV1 e PV2). Só ele deve mexer: é preciso desligar as placas e a rede, os dois, e esperar 5 minutos.",
    "Na mesma visita, peça para contar as placas de cada string, medir a tensão de cada uma e procurar sombra ou placa com defeito.",
    "Depois do serviço, esta tela deve mostrar energia na PV1 e na PV2. O ganho da ligação é de cerca de 1 kWh por dia, menos do que o tempo faz variar; já o da limpeza aparece nos dias de céu limpo.",
    "Acompanhe a geração de cada dia por 1 ou 2 meses. A média desta tela demora a mudar, porque conta desde o início.",
    `Só então avalie comprar mais placas. O inversor aceita até ${maximo}.`,
  ];
  return (
    <section className="bg-slate-900 border border-amber-500/40 rounded-xl p-4 md:p-5">
      <h2 className="text-sm font-semibold text-amber-200 flex items-center gap-2">
        <AlertTriangle size={16} className="shrink-0" /> A entrada PV{vazia} está sem placas
      </h2>
      <div className="grid md:grid-cols-2 gap-5 mt-3 text-sm text-slate-300">
        <div className="space-y-2">
          <p>Toda a geração dos últimos 3 dias entrou pela PV{3 - vazia}, com corrente de até {num(i_max_a, 1)} A. O limite por entrada é {num(u.i_max_mppt_a)} A.</p>
          <p>O mais provável é que as duas strings estejam juntas na mesma entrada. Com tamanhos diferentes elas se atrapalham um pouco o dia todo, e nos picos de sol o inversor corta o que passar do limite.</p>
          <p>Separar as duas deve render cerca de {num(ganhoPct)}%, ou {num(ganhoLigacao)} kWh por mês, do jeito que as placas estão hoje. Se elas estiverem sujas, lavar vem primeiro: limpas, elas batem mais vezes no limite, e separar pode render perto de 6%. O resto do que falta para o previsto tem outra causa: sujeira, sombra, placa com defeito ou uma previsão otimista.</p>
        </div>
        <ol className="list-decimal pl-5 space-y-1.5 text-slate-200">
          {passos.map((p) => <li key={p}>{p}</li>)}
        </ol>
      </div>
    </section>
  );
}

function Simulador({ u, f }: { u: Usina; f?: FaturasResumo }) {
  const [escolha, setPlacas] = useState(u.placas);
  const [corrigida, setCorrigida] = useState(true);
  const [custo, setCusto] = useState("");

  const { maximo, separadas, ganhoPct, necessidade, cenarios, simular } = simulador(u, f);
  const placas = Math.min(Math.max(escolha, u.placas), maximo); // o total da usina pode mudar com a tela aberta
  const { geracao, saldo, ganhoMes, meses } = simular(placas, corrigida, custo);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      <Painel titulo="Cenários de geração média por mês"
        nota={necessidade != null
          ? `A linha marca o consumo médio das casas: cerca de ${num(necessidade)} kWh por mês (rede + uso direto estimado).`
          : "Importe as faturas para comparar com o consumo das casas."}>
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={cenarios} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid horizontal={false} stroke={COR.grade} />
            <XAxis type="number" {...eixo} />
            <YAxis type="category" dataKey="nome" {...eixo} width={130} />
            <Tooltip {...dica} formatter={(v: number) => [emKwh(v), "Geração"]} />
            <Bar dataKey="kwh" radius={[0, 4, 4, 0]} maxBarSize={26} isAnimationActive={false}>
              {cenarios.map((c, i) => <Cell key={c.nome} fill={i === 0 ? COR.neutro : COR.geradora} />)}
              <LabelList dataKey="kwh" position="insideLeft" formatter={(v: number) => num(v)} fill="#0f172a" fontSize={12} fontWeight={700} />
            </Bar>
            {necessidade != null && <ReferenceLine x={necessidade} stroke={COR.recebedora} strokeWidth={2} strokeDasharray="5 4" ifOverflow="extendDomain" />}
          </BarChart>
        </ResponsiveContainer>
      </Painel>

      <Painel titulo="Simulador">
        <div className="space-y-5 text-sm">
          <label className="block">
            <span className="flex justify-between text-slate-300">
              <span>Número de placas</span>
              <strong className="text-white">{placas} ({num((placas * u.placa_wp) / 1000, 2)} kWp)</strong>
            </span>
            <input type="range" min={u.placas} max={maximo} value={placas}
              onChange={(e) => setPlacas(Number(e.target.value))} className="w-full mt-2 accent-solar-500" />
          </label>
          {!separadas && (
            <label className="flex items-center gap-2 text-slate-200">
              <input type="checkbox" checked={corrigida} onChange={(e) => setCorrigida(e.target.checked)} className="w-4 h-4 accent-solar-500" />
              Uma string em cada entrada (ligação corrigida)
            </label>
          )}
          <label className="block text-slate-300">
            Quanto custaria (R$)
            <input inputMode="decimal" value={custo} onChange={(e) => setCusto(e.target.value)} placeholder="Ex.: 3.500"
              className="mt-1 w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:ring-2 focus:ring-solar-500" />
          </label>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-slate-800 pt-4">
            <Dado nome="Geração por mês" valor={`${num(geracao)} kWh`} />
            <Dado nome={saldo != null && saldo < 0 ? "Falta por mês" : "Sobra por mês"}
              valor={saldo != null ? `${num(Math.abs(saldo))} kWh` : "–"}
              cor={saldo == null ? undefined : saldo < 0 ? "text-amber-400" : "text-emerald-400"} />
            <Dado nome="Economia a mais por mês" valor={reais(ganhoMes)} />
            <Dado nome="O investimento se paga em"
              valor={meses ? (meses < 24 ? `${num(Math.ceil(meses))} meses` : `${num(meses / 12, 1)} anos`) : "–"} />
          </dl>
          {placas > u.placas && (
            <p className="text-amber-200 text-xs">
              {placas === maximo && `${maximo} placas é o máximo que o inversor aceita. `}
              Aumentar a usina exige novo pedido de conexão à Energisa. O instalador também precisa conferir a tensão de cada string, que não pode chegar a 550 V, e a da rede, que sobe quando a usina gera mais.
            </p>
          )}
          <p className="text-xs text-slate-400">
            Estimativa a partir do que a usina gera de verdade: supõe que as placas novas rendam como as atuais{separadas ? ". A média ainda conta o tempo da ligação antiga, então o real tende a ser um pouco maior." : ` e que corrigir a ligação renda cerca de ${num(ganhoPct)}%.`}
            {f?.economia_por_kwh ? ` Cada kWh de crédito poupou ${reais(f.economia_por_kwh)} nas suas faturas, já sem a taxa dos fios.` : ""}
            {" "}O que passar do consumo das casas vira crédito e não entra na economia.
          </p>
        </div>
      </Painel>
    </div>
  );
}

function Dado({ nome, valor, cor = "text-white" }: { nome: string; valor: string; cor?: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-400">{nome}</dt>
      <dd className={`text-lg font-bold ${cor}`}>{valor}</dd>
    </div>
  );
}
