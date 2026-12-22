// Histórico: a análise por período (potência, tensão, energia e temperatura).
import { memo, useState } from "react";

import { api } from "./api";
import { EscolhaDia } from "./Calendario";
import { useDados } from "./dados";
import { dataBR, diaCurto, hojeISO, num, somarDias } from "./formato";
import { Consulta, Curva, Idade, usePuxar } from "./graficos";
import type { Leitura, Resumo } from "./tipos";
import { COR, Cartao, CopiaDe, Medidas, Opcoes, Tela, Voltar } from "./ui";

export function Historico({ aoVoltar }: { aoVoltar: () => void }) {
  const hoje = hojeISO();
  const [escolhido, setEscolhido] = useState<string | null>(null); // o último dia do período; null = hoje, mesmo se o dia virar com a tela aberta
  const [dias, setDias] = useState(1);
  const fim = escolhido ?? hoje, inicio = somarDias(fim, 1 - dias);
  const curva = useDados(() => api.curva(inicio, dias === 1 ? 500 : 400, fim), fim === hoje ? 30_000 : 0, dias === 1 ? `curva-${fim}` : `curva-${inicio}-${fim}`);
  const resumo = useDados<Resumo | null>(async () => (dias === 1 ? api.resumo(fim) : null), dias === 1 && fim === hoje ? 60_000 : 0, dias === 1 ? `resumo-${fim}` : "");
  const puxar = usePuxar(curva.recarregar, resumo.recarregar);
  const r = resumo.dados;
  return (
    <Tela titulo="Histórico" direita={<Voltar aoVoltar={aoVoltar} />} {...puxar}>
      <Cartao>
        <Opcoes valor={dias} aoMudar={setDias} opcoes={[[1, "Um dia"], [3, "3 dias"], [7, "7 dias"], [30, "30 dias"]]} />
        <EscolhaDia dia={fim} dias={dias} aoMudar={(d) => setEscolhido(d === hoje ? null : d)} />
      </Cartao>
      <CopiaDe quando={curva.quando} erro={curva.erro} />

      {r && r.total_leituras > 0 ? (
        <Cartao titulo="Resumo do dia">
          <Idade q={resumo} />
          <Medidas itens={[
            ["Energia do dia", `${num(r.kwh_dia, 2)} kWh`],
            ["Pico de potência", `${num(r.pico_potencia_w)} W`],
            ["Temperatura máxima", `${num(r.temp_maxima_c, 1)} °C`],
            ["Leituras", num(r.total_leituras), `${r.primeira_leitura?.slice(11, 16) ?? "–"} → ${r.ultima_leitura?.slice(11, 16) ?? "–"}`],
          ]} />
        </Cartao>
      ) : !r && resumo.erro && curva.dados ? <Cartao titulo="Resumo do dia"><Idade q={resumo} /></Cartao> : null}

      <Consulta q={{ ...curva, quando: null }} vazio={(c) => (c.data.length ? null : dias === 1 ? `Não há leituras em ${dataBR(fim)}.` : `Não há leituras de ${diaCurto(inicio)} a ${dataBR(fim)}.`)}>
        {(c) => <Curvas pontos={c.data} />}
      </Consulta>
    </Tela>
  );
}

const Curvas = memo(function Curvas({ pontos }: { pontos: Leitura[] }) {
  const trifasico = pontos.some((r) => r.v_l2 > 10 || r.v_l3 > 10);
  return (
    <>
      <Cartao titulo="Potência" nota="Saída do inversor e as duas entradas das placas.">
        <Curva pontos={pontos} unidade="W" zero area series={[
          { chave: "p_ativa_total", nome: "Saída", cor: COR.solar },
          { chave: "p_pv1", nome: "PV1", cor: COR.azul, tracejada: true },
          { chave: "p_pv2", nome: "PV2", cor: COR.verde, tracejada: true },
        ]} />
      </Cartao>
      <Cartao titulo={trifasico ? "Tensão da rede por fase" : "Tensão da rede"}>
        <Curva pontos={pontos} unidade="V" casas={0} series={[
          { chave: "v_l1", nome: trifasico ? "L1" : "Rede", cor: "#f472b6" },
          ...(trifasico ? [{ chave: "v_l2" as const, nome: "L2", cor: "#a78bfa" }, { chave: "v_l3" as const, nome: "L3", cor: COR.azul }] : []),
        ]} />
      </Cartao>
      <Cartao titulo="Energia acumulada no dia">
        <Curva pontos={pontos} unidade="kWh" casas={1} zero area series={[{ chave: "e_dia", nome: "Gerado", cor: COR.verde }]} />
      </Cartao>
      <Cartao titulo="Temperatura do inversor">
        <Curva pontos={pontos} unidade="°C" casas={0} series={[{ chave: "temp_inversor", nome: "Temperatura", cor: "#fb923c" }]} />
      </Cartao>
    </>
  );
});
