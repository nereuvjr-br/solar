// Início: a usina explicada para quem não é da área (a mesma tela do painel na web).
import { useMemo } from "react";
import { Text, View } from "react-native";

import { SOL_ATE, SOL_DAS } from "./config";
import { avisosDaLeitura, type Aviso } from "./alertas";
import { api, ondeEstou } from "./api";
import { useDados, useLeitura } from "./dados";
import { diaCurto, hojeISO, mesCurto, num, reais } from "./formato";
import { GraficoDias, GraficoHoje } from "./graficos";
import type { Leitura } from "./tipos";
import { COR, Cartao, Indicador, Selo, Tela, Texto, Vazio } from "./ui";

const horaAgora = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };

function comparacao(w: number) {
  const ar = Math.floor(w / 1000);
  if (ar === 1) return "Daria para manter 1 ar-condicionado ligado.";
  if (ar > 1) return `Daria para manter ${ar} aparelhos de ar-condicionado ligados ao mesmo tempo.`;
  return `Daria para acender cerca de ${num(Math.floor(w / 100) * 10)} lâmpadas LED.`;
}

export const COR_AVISO = { critical: COR.vermelho, warning: COR.solar, info: COR.azul } as const;

export function AvisoCartao({ a }: { a: Aviso }) {
  const cor = COR_AVISO[a.gravidade];
  return (
    <View style={{ backgroundColor: COR.cartao, borderColor: cor, borderWidth: 1, borderLeftWidth: 4, borderRadius: 12, padding: 14, gap: 4 }}>
      <Text style={{ color: "#fff", fontSize: 15, fontWeight: "700" }}>{a.titulo}</Text>
      <Texto suave>{a.texto}</Texto>
      {a.detalhe ? <Texto pequeno cor={COR.apagado}>{a.detalhe}</Texto> : null}
    </View>
  );
}

/** Os avisos em vigor, calculados com a leitura mais recente (a tela Avisos usa o mesmo cálculo). */
export function useAvisos(d: Leitura | null): Aviso[] {
  const h = horaAgora();
  const solFirme = h >= SOL_DAS && h <= SOL_ATE;
  return useMemo(() => avisosDaLeitura(d, solFirme), [d, solFirme]);
}

export function Inicio() {
  const { d, conexao } = useLeitura();
  const hoje = hojeISO();
  const hist = useDados(() => api.curva(hoje), 60_000);
  const usina = useDados(api.usina, 300_000);
  const diario = useDados(() => api.diario(30), 300_000);
  const faturas = useDados(api.faturas, 600_000);
  const avisos = useAvisos(d);

  const recarregar = () => { void hist.recarregar(); void usina.recarregar(); void diario.recarregar(); void faturas.recarregar(); };
  const selo = <Selo texto={conexao === "ao vivo" ? "Ao vivo" : conexao === "conectando" ? "Conectando" : "Sem conexão"} cor={conexao === "ao vivo" ? COR.verde : conexao === "conectando" ? COR.solar : COR.vermelho} />;

  if (!d) {
    return <Tela titulo="Sua energia solar" direita={selo} aoAtualizar={recarregar}><Vazio>Carregando…</Vazio></Tela>;
  }

  const leituraDeHoje = d.timestamp.slice(0, 10) === hoje;
  const geradoHoje = leituraDeHoje ? d.e_dia : 0;
  const previsto = usina.dados?.previsto_dia_kwh;
  const pct = previsto ? (geradoHoje / previsto) * 100 : null;
  const porKwh = faturas.dados?.economia_por_kwh;
  const inversorW = usina.dados?.inversor_w ?? 10_000;
  const h = horaAgora();
  const nowSolar = h >= SOL_DAS && h <= SOL_ATE + 0.5;
  const w = d.p_ativa_total;
  const gerando = w > 100;
  const semDados = avisos.some((a) => a.id === "stale" && a.gravidade === "critical");
  const antiga = (d.delta_s ?? 0) > 900;

  const s = semDados ? { ico: "📡", cor: COR.vermelho, titulo: "Sem notícias da usina", texto: "O painel não está recebendo dados do inversor. Veja o aviso abaixo." }
    : d.status_code === 3 ? { ico: "⛔", cor: COR.vermelho, titulo: "O inversor está com defeito", texto: "A usina precisa de atenção. Veja o aviso abaixo." }
    : gerando && !antiga ? {
        ico: w >= inversorW * 0.25 ? "☀️" : "⛅", cor: COR.solar,
        titulo: w >= inversorW * 0.6 ? "Gerando muita energia agora" : w >= inversorW * 0.25 ? "Gerando bem agora" : "Gerando pouca energia agora",
        texto: w >= inversorW * 0.25 ? comparacao(w) : `${comparacao(w)} É normal com nuvens, no começo da manhã e no fim da tarde.`,
      }
    : nowSolar ? { ico: "⛅", cor: COR.suave, titulo: "Esperando o sol", texto: "Ainda não há sol suficiente para gerar. A usina começa sozinha." }
    : { ico: "🌙", cor: COR.azul, titulo: "A usina está descansando", texto: "De noite não há geração, e isso é normal. Ela volta sozinha ao amanhecer." };
  const mostraPotencia = gerando && !semDados && !antiga;

  const ultimas = (faturas.dados?.unidades ?? [])
    .map((u) => faturas.dados!.faturas.filter((x) => x.uc === u.uc).at(-1))
    .filter((x) => x != null);

  return (
    <Tela titulo="Sua energia solar" direita={selo} aoAtualizar={recarregar}>
      <Text style={{ color: COR.suave, fontSize: 13, marginTop: -8 }}>
        Atualizado {leituraDeHoje ? "hoje" : `em ${diaCurto(d.timestamp)}`} às {d.timestamp.slice(11, 16)} · {ondeEstou() === "casa" ? "rede de casa" : "internet"}
      </Text>

      <Cartao>
        <View style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
          <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: s.cor + "26", alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 30 }}>{s.ico}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: "#fff", fontSize: 18, fontWeight: "700" }}>{s.titulo}</Text>
            {mostraPotencia ? <Text style={{ color: COR.solar, fontSize: 38, fontWeight: "700" }}>{num(w / 1000, 1)}<Text style={{ fontSize: 16, color: COR.suave, fontWeight: "400" }}> kW</Text></Text> : null}
          </View>
        </View>
        <Texto suave>{s.texto}</Texto>
      </Cartao>

      {avisos.map((a) => <AvisoCartao key={a.id} a={a} />)}

      <Indicador rotulo="Energia gerada hoje" valor={num(geradoHoje, 1)} unidade="kWh" pct={pct}>
        {pct != null ? <Texto pequeno suave>{num(pct)}% do esperado para um dia inteiro.</Texto> : null}
        {porKwh ? <Texto pequeno suave>Vale cerca de {reais(geradoHoje * porKwh)} na conta de luz.</Texto> : null}
      </Indicador>
      <Indicador rotulo="Energia gerada neste mês" valor={num(usina.dados?.mes.kwh)} unidade="kWh"
        pct={usina.dados?.mes.previsto_kwh ? (usina.dados.mes.kwh / usina.dados.mes.previsto_kwh) * 100 : null}>
        {usina.dados ? <Texto pequeno suave>O esperado até o fim de hoje é {num(usina.dados.mes.previsto_kwh)} kWh.</Texto> : null}
      </Indicador>
      <Indicador rotulo="Dinheiro economizado" cor={COR.verde}
        valor={faturas.dados?.faturas.length ? reais(faturas.dados.totais.economia_rs) : "–"}>
        {faturas.dados?.faturas.length
          ? <Texto pequeno suave>Somando as contas de {mesCurto(faturas.dados.totais.meses[0])} a {mesCurto(faturas.dados.totais.meses.at(-1)!)}.</Texto>
          : <Texto pequeno suave>Importe as contas de luz no painel para calcular.</Texto>}
      </Indicador>

      <Cartao titulo="Geração ao longo do dia de hoje" nota="Quanto mais alta a curva, mais energia as placas produziam naquela hora (kW). Quedas rápidas costumam ser nuvens.">
        <GraficoHoje dados={hist.dados?.data ?? []} />
      </Cartao>

      <Cartao titulo="Geração dia a dia" nota={previsto ? `Cada barra é um dia (kWh). A linha tracejada é o esperado: ${num(previsto)} kWh por dia.` : "Cada barra é um dia (kWh)."}>
        <GraficoDias dias={diario.dados?.dias ?? []} previsto={previsto} />
      </Cartao>

      <Saude d={d} avisos={avisos} />

      <Cartao titulo="Últimas contas de luz" nota="Quanto veio e quanto viria sem a energia solar.">
        {ultimas.length === 0 ? <Vazio>Nenhuma conta importada ainda.</Vazio> : ultimas.map((c) => {
          const sem = c.valor_total + c.economia_rs;
          return (
            <View key={c.uc} style={{ gap: 4, marginTop: 6 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Texto>{c.cidade}, {mesCurto(c.referencia)}</Texto>
                <Text style={{ color: "#fff", fontSize: 18, fontWeight: "700" }}>{reais(c.valor_total)}</Text>
              </View>
              <Texto pequeno suave>Sem o solar viria perto de {reais(sem)}. <Text style={{ color: COR.verde }}>Você economizou {reais(c.economia_rs)}.</Text></Texto>
            </View>
          );
        })}
      </Cartao>
    </Tela>
  );
}

function Saude({ d, avisos }: { d: Leitura; avisos: Aviso[] }) {
  const tem = (...ids: string[]) => avisos.find((a) => ids.some((id) => a.id.startsWith(id)));
  const antiga = (d.delta_s ?? 0) > 900;
  const semDados = tem("stale")?.gravidade === "critical";
  const ok = (t: string, soGerando = false) => semDados ? "Sem informação" : soGerando && (antiga || d.p_ativa_total <= 100) ? "Conferida só durante a geração" : t;
  const itens = [
    { nome: "Comunicação com o inversor", ok: antiga ? "Em pausa até o amanhecer" : "Funcionando", aviso: tem("stale") },
    { nome: "Funcionamento do inversor", ok: ok("Sem defeitos"), aviso: tem("fault", "pf_low") },
    { nome: "Temperatura do inversor", ok: ok(antiga ? "Normal" : `Normal (${num(d.temp_inversor)} °C)`), aviso: tem("temp") },
    { nome: "Energia da rua", ok: ok("Normal", true), aviso: tem("v_grid", "freq") },
    { nome: "Ligação das placas", ok: ok("Normal", true), aviso: tem("mppt", "string", "i_pv") },
  ];
  const ruins = itens.filter((i) => i.aviso).length;
  const grave = itens.some((i) => i.aviso?.gravidade === "critical");
  return (
    <Cartao titulo="Está tudo bem com o sistema?" nota={grave ? "Não. Há um problema que precisa de ação." : ruins === 0 ? "Sim, nada precisa da sua atenção agora." : ruins === 1 ? "Quase tudo. Há 1 ponto para conferir." : `Há ${ruins} pontos para conferir.`}>
      {itens.map((i) => {
        const critico = i.aviso?.gravidade === "critical";
        return (
          <View key={i.nome} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 }}>
            <Text style={{ fontSize: 16 }}>{!i.aviso ? (semDados ? "⚪" : "✅") : critico ? "❌" : "⚠️"}</Text>
            <Text style={{ color: COR.texto, flex: 1, fontSize: 14 }}>{i.nome}</Text>
            <Text style={{ color: !i.aviso ? COR.suave : critico ? COR.vermelho : COR.solar, fontSize: 12, textAlign: "right", maxWidth: 130 }}>
              {!i.aviso ? i.ok : critico ? "Precisa de ação" : "Vale conferir"}
            </Text>
          </View>
        );
      })}
    </Cartao>
  );
}
