// Histórico: a análise por período (potência, tensão, energia e temperatura).
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { api } from "./api";
import { useDados } from "./dados";
import { num } from "./formato";
import { Curva } from "./graficos";
import { COR, Cartao, Medidas, Opcoes, Tela, Voltar, Vazio } from "./ui";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const somar = (dia: string, n: number) => { const d = new Date(`${dia}T12:00:00`); d.setDate(d.getDate() + n); return iso(d); };
const br = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;

export function Historico({ aoVoltar }: { aoVoltar: () => void }) {
  const hoje = iso(new Date());
  const [dia, setDia] = useState(hoje);
  const [dias, setDias] = useState(1); // quantos dias a partir de "dia" (1 = só o dia)
  const fim = somar(dia, dias - 1) > hoje ? hoje : somar(dia, dias - 1);
  const k = `${dia}|${fim}`;
  const { dados, erro, carregando, recarregar } = useDados(() => api.curva(dia, 400, fim), k.includes(hoje) ? 30_000 : 0);
  const resumo = useDados(() => api.resumo(dias === 1 ? dia : undefined), dia === hoje ? 60_000 : 0);
  const pts = dados?.data ?? [];
  const trifasico = pts.some((r) => r.v_l2 > 10 || r.v_l3 > 10);
  const mudar = (n: number) => { const novo = somar(dia, n); if (novo <= hoje) { setDia(novo); setTimeout(() => { void recarregar(); void resumo.recarregar(); }, 0); } };

  return (
    <Tela titulo="Histórico" direita={<Voltar aoVoltar={aoVoltar} />} aoAtualizar={() => { void recarregar(); void resumo.recarregar(); }} atualizando={carregando}>
      <Cartao>
        <Opcoes valor={dias} aoMudar={(d) => { setDias(d); if (d > 1 && dia === hoje) setDia(somar(hoje, -(d - 1))); }}
          opcoes={[[1, "Um dia"], [3, "3 dias"], [7, "7 dias"], [30, "30 dias"]]} />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
          <Pressable onPress={() => mudar(-dias)} hitSlop={10}><Text style={s.seta}>‹</Text></Pressable>
          <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>{dias === 1 ? br(dia) : `${br(dia).slice(0, 5)} a ${br(fim).slice(0, 5)}`}</Text>
          <Pressable onPress={() => mudar(dias)} hitSlop={10} disabled={fim >= hoje}><Text style={[s.seta, fim >= hoje && { opacity: 0.25 }]}>›</Text></Pressable>
        </View>
      </Cartao>

      {resumo.dados && dias === 1 ? (
        <Cartao titulo="Resumo do dia">
          <Medidas itens={[
            ["Energia do dia", `${num(resumo.dados.kwh_dia, 2)} kWh`],
            ["Pico de potência", `${num(resumo.dados.pico_potencia_w)} W`],
            ["Temperatura máxima", `${num(resumo.dados.temp_maxima_c, 1)} °C`],
            ["Leituras", num(resumo.dados.total_leituras), `${resumo.dados.primeira_leitura?.slice(11, 16) ?? "–"} → ${resumo.dados.ultima_leitura?.slice(11, 16) ?? "–"}`],
          ]} />
        </Cartao>
      ) : null}

      {erro ? <Vazio>{erro}</Vazio> : pts.length === 0 && !carregando ? <Vazio>Nenhum dado encontrado para o período.</Vazio> : (
        <>
          <Cartao titulo="Potência" nota="Saída do inversor e as duas entradas das placas.">
            <Curva pontos={pts} unidade="W" zero area series={[
              { chave: "p_ativa_total", nome: "Saída", cor: COR.solar },
              { chave: "p_pv1", nome: "PV1", cor: COR.azul, tracejada: true },
              { chave: "p_pv2", nome: "PV2", cor: COR.verde, tracejada: true },
            ]} />
          </Cartao>
          <Cartao titulo={trifasico ? "Tensão da rede por fase" : "Tensão da rede"}>
            <Curva pontos={pts} unidade="V" casas={0} series={[
              { chave: "v_l1", nome: trifasico ? "L1" : "Rede", cor: "#f472b6" },
              ...(trifasico ? [{ chave: "v_l2" as const, nome: "L2", cor: "#a78bfa" }, { chave: "v_l3" as const, nome: "L3", cor: COR.azul }] : []),
            ]} />
          </Cartao>
          <Cartao titulo="Energia acumulada no dia">
            <Curva pontos={pts} unidade="kWh" casas={1} zero area series={[{ chave: "e_dia", nome: "Gerado", cor: COR.verde }]} />
          </Cartao>
          <Cartao titulo="Temperatura do inversor">
            <Curva pontos={pts} unidade="°C" casas={0} series={[{ chave: "temp_inversor", nome: "Temperatura", cor: "#fb923c" }]} />
          </Cartao>
        </>
      )}
    </Tela>
  );
}

const s = { seta: { color: COR.solar, fontSize: 34, paddingHorizontal: 12 } } as const;
