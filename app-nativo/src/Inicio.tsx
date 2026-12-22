// Início: a usina explicada para quem não é da área (a mesma tela do painel na web).
import { useMemo } from "react";
import { Text, View } from "react-native";

import { avisosDaLeitura, juntarAvisos, type Aviso } from "./alertas";
import { api, ondeEstou } from "./api";
import { Clima } from "./Clima";
import { useDados, useLeitura, useSemConexao } from "./dados";
import { Energia } from "./Energia";
import { diaCurto, hojeISO, mesCurto, num, reais } from "./formato";
import { PalavrasDoInicio } from "./Glossario";
import { Consulta, GraficoDias, GraficoHoje, Idade, usePuxar } from "./graficos";
import { deDia, horaDe, solFirme, useSol, type Janela } from "./sol";
import type { AvisoServidor, FaturasResumo, Leitura, Sol } from "./tipos";
import { COR, Barra, Cartao, CopiaDe, Indicador, Selo, Tela, Texto, Vazio } from "./ui";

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

const NOITE_S = 18 * 3600; // nenhuma noite dura tanto: sem leitura há mais tempo que isto, algo parou, mesmo que agora esteja escuro

/** Os avisos que o servidor tem em aberto. Sem cópia no telefone: os que estavam abertos outro dia não dizem nada sobre agora. */
export const useAbertos = () => useDados(api.avisosAbertos, 60_000);

/**
 * Os avisos em vigor, iguais em todas as telas: os da leitura mais recente e os que o servidor tem em aberto. semNoticia = o telefone
 * está sem falar com o servidor: a leitura velha não diz nada sobre a usina, então não há o que avisar.
 */
export function useAvisos(d: Leitura | null, semNoticia: boolean, abertos: AvisoServidor[] | undefined): Aviso[] {
  const firme = solFirme(useSol().janela) || (d?.delta_s ?? 0) > NOITE_S;
  return useMemo(() => (d && !semNoticia ? juntarAvisos(avisosDaLeitura(d, firme), abertos ?? [], d) : []), [d, firme, semNoticia, abertos]);
}

/** O servidor responde, mas o inversor parou de mandar leituras */
const parou = (avisos: Aviso[], d: Leitura) =>
  avisos.some((a) => a.gravidade === "critical" && (a.id === "stale" || (["offline", "sem_dados"].includes(a.id) && (d.delta_s ?? 0) > 120)));

/** A frase grande do alto da tela: o que a usina está fazendo agora */
function situacao({ d, semNoticia, avisos, janela, sol, inversorW }: { d: Leitura; semNoticia: boolean; avisos: Aviso[]; janela: Janela; sol: Sol | null; inversorW: number }) {
  const w = d.p_ativa_total;
  const amanha = `ao amanhecer${sol ? `, por volta das ${sol.nascer}` : ""}`;
  if (semNoticia) return { ico: "📵", cor: COR.solar, titulo: "O telefone está sem notícias da usina", texto: "Os números desta tela são os últimos que chegaram. Isto é a conexão com o servidor: não quer dizer que a usina parou." };
  if (parou(avisos, d)) return { ico: "📡", cor: COR.vermelho, titulo: "Sem notícias da usina", texto: "O painel não está recebendo dados do inversor. Veja o aviso abaixo." };
  if (avisos.some((a) => a.id === "fault")) return { ico: "⛔", cor: COR.vermelho, titulo: "O inversor está com defeito", texto: "A usina precisa de atenção. Veja o aviso abaixo." };
  const antiga = (d.delta_s ?? 0) > 900;
  if (w > 100 && !antiga) {
    const bem = w >= inversorW * 0.25;
    return {
      ico: bem ? "☀️" : "⛅", cor: COR.solar, potencia: true,
      titulo: w >= inversorW * 0.6 ? "Gerando muita energia agora" : bem ? "Gerando bem agora" : "Gerando pouca energia agora",
      texto: bem ? comparacao(w) : `${comparacao(w)} É normal com nuvens, no começo da manhã e no fim da tarde.`,
    };
  }
  if (avisos.some((a) => a.gravidade === "critical")) return { ico: "⛔", cor: COR.vermelho, titulo: "A usina não está gerando", texto: "Ela precisa de atenção. Veja o aviso abaixo." };
  if (solFirme(janela) && !antiga) return { ico: "🌧️", cor: COR.solar, titulo: "Quase sem geração agora", texto: "A esta hora isso só é normal com chuva forte. Se o céu está claro, veja se o disjuntor do solar está ligado e se há algum aviso no visor do inversor." };
  if (!deDia(janela)) return { ico: "🌙", cor: COR.azul, titulo: "A usina está descansando", texto: `De noite não há geração, e isso é normal. Ela volta sozinha ${amanha}.` };
  if (horaDe(new Date()) >= janela.firmeAte) return { ico: "🌇", cor: COR.suave, titulo: "O dia está acabando", texto: `O sol já está fraco para gerar. A usina volta sozinha ${amanha}.` };
  return { ico: "⛅", cor: COR.suave, titulo: "Esperando o sol", texto: "Ainda não há sol suficiente para gerar. A usina começa sozinha." };
}

export function Inicio() {
  const leitura = useLeitura();
  const { d, conexao } = leitura;
  const semNoticia = leitura.quando !== null;
  const hoje = hojeISO();
  const hist = useDados(() => api.curva(hoje, 500), 60_000, `curva-${hoje}`);
  const usina = useDados(api.usina, 300_000, "usina");
  const diario = useDados(() => api.diario(30), 300_000, "diario-30");
  const faturas = useDados(api.faturas, 600_000, "faturas");
  const { sol, janela } = useSol();
  const abertos = useAbertos();
  const avisos = useAvisos(d, semNoticia, abertos.dados?.alertas);
  const puxar = usePuxar(leitura.recarregar, abertos.recarregar, hist.recarregar, usina.recarregar, diario.recarregar, faturas.recarregar);
  const semRede = useSemConexao(); // sem o tempo real, a leitura ainda chega a cada 30 s: só é "Sem conexão" quando nem ela vem
  const selo = semNoticia || semRede ? <Selo texto="Sem conexão" cor={COR.vermelho} />
    : conexao === "ao vivo" ? <Selo texto="Ao vivo" cor={COR.verde} /> : <Selo texto="Conectando" cor={COR.solar} />;

  if (!d) return <Tela titulo="Sua energia solar" direita={selo} {...puxar}><Vazio>{leitura.erro ?? "Carregando…"}</Vazio></Tela>;

  // Sem leitura de hoje, de madrugada a geração é zero; se as leituras pararam de chegar, não dá para saber
  const leituraDeHoje = d.timestamp.slice(0, 10) === hoje;
  const semDados = semNoticia || parou(avisos, d);
  const geradoHoje = leituraDeHoje ? d.e_dia : semDados ? null : 0;
  const u = usina.dados, f = faturas.dados, meses = f?.totais.meses ?? [];
  const previsto = u?.previsto_dia_kwh;
  const pct = previsto && geradoHoje !== null ? (geradoHoje / previsto) * 100 : null;
  const porKwh = f?.economia_por_kwh;
  const s = situacao({ d, semNoticia, avisos, janela, sol, inversorW: u?.inversor_w ?? 10_000 });
  const porSol = sol && horaDe(new Date()) < janela.por ? ` O sol se põe às ${sol.por}.` : "";

  return (
    <Tela titulo="Sua energia solar" direita={selo} {...puxar}>
      <Text style={{ color: COR.suave, fontSize: 13, marginTop: -8 }}>
        Última leitura {leituraDeHoje ? "hoje" : `em ${diaCurto(d.timestamp)}`} às {d.timestamp.slice(11, 16)} · {ondeEstou() === "casa" ? "rede de casa" : "internet"}
      </Text>
      <CopiaDe quando={leitura.quando} erro={leitura.erro} />

      <Cartao>
        <View style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
          <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: s.cor + "26", alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 30 }}>{s.ico}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: "#fff", fontSize: 18, fontWeight: "700" }}>{s.titulo}</Text>
            {s.potencia ? <Text style={{ color: COR.solar, fontSize: 38, fontWeight: "700" }}>{num(d.p_ativa_total / 1000, 1)}<Text style={{ fontSize: 16, color: COR.suave, fontWeight: "400" }}> kW</Text></Text> : null}
          </View>
        </View>
        <Texto suave>{s.texto}</Texto>
        <View style={{ marginTop: 8 }}><Energia gerando={!!s.potencia} /></View>
      </Cartao>

      {avisos.map((a) => <AvisoCartao key={a.id} a={a} />)}

      <Indicador rotulo={semDados && leituraDeHoje ? "Energia gerada hoje, até a última leitura" : "Energia gerada hoje"} valor={num(geradoHoje, 1)} unidade="kWh" pct={pct}>
        {pct != null ? <Texto pequeno suave>{num(pct)}% do esperado para um dia inteiro.{porSol}</Texto> : null}
        {geradoHoje === null ? <Texto pequeno suave>Hoje ainda não chegou nenhuma leitura.</Texto> : null}
        {porKwh && geradoHoje !== null ? <Texto pequeno suave>Vale cerca de {reais(geradoHoje * porKwh)} na conta de luz.</Texto> : null}
      </Indicador>
      <Indicador rotulo="Energia gerada neste mês" valor={num(u?.mes.kwh)} unidade="kWh" pct={u?.mes.previsto_kwh ? (u.mes.kwh / u.mes.previsto_kwh) * 100 : null}>
        {u?.mes.desde ? <Texto pequeno suave>O esperado até o fim de hoje é {num(u.mes.previsto_kwh)} kWh.{u.mes.desde.endsWith("-01") ? "" : ` Contando desde ${diaCurto(u.mes.desde)}, quando o painel começou a medir.`}</Texto> : null}
        <Idade q={usina} />
      </Indicador>
      <Indicador rotulo="Dinheiro economizado" cor={COR.verde} valor={f && meses.length ? reais(f.totais.economia_rs) : "–"}>
        {f ? <Texto pequeno suave>{meses.length > 1 ? `Somando as contas de ${mesCurto(meses[0])} a ${mesCurto(meses.at(-1)!)}.` : meses.length ? `Contando ${f.faturas.filter((x) => x.referencia === meses[0]).length > 1 ? "as contas" : "a conta"} de ${mesCurto(meses[0])}.` : "Adicione as contas de luz na aba Contas para calcular."}</Texto> : null}
        <Idade q={faturas} />
      </Indicador>

      <Clima />

      <Cartao titulo="Geração ao longo do dia de hoje" nota="Quanto mais alta a curva, mais energia as placas produziam naquela hora (kW). Quedas rápidas costumam ser nuvens.">
        <Consulta q={hist} vazio={(h) => (h.data.length ? null : horaDe(new Date()) >= janela.firmeDas ? "Nenhuma leitura hoje ainda." : "A curva aparece quando o sol nascer.")}>{(h) => <GraficoHoje dados={h.data} />}</Consulta>
      </Cartao>

      <Cartao titulo="Geração dia a dia" nota={previsto ? `Cada barra é um dia (kWh). A linha tracejada é o esperado: ${num(previsto)} kWh por dia, em média.` : "Cada barra é um dia (kWh)."}>
        <Consulta q={diario}>{(x) => <GraficoDias dias={x.dias} previsto={previsto} />}</Consulta>
      </Cartao>

      <Saude d={d} avisos={avisos} semNoticia={semNoticia} conferiu={abertos.dados !== null} />

      <Cartao titulo="Últimas contas de luz" nota="Quanto veio e quanto viria sem a energia solar.">
        <Consulta q={faturas} vazio={(x) => (x.faturas.length ? null : "Nenhuma conta ainda. Adicione na aba Contas.")}>{(x) => <UltimasContas f={x} />}</Consulta>
      </Cartao>

      <PalavrasDoInicio />
    </Tela>
  );
}

function UltimasContas({ f }: { f: FaturasResumo }) {
  return f.unidades.map((u) => f.faturas.filter((x) => x.uc === u.uc).at(-1)).filter((c) => c != null).map((c) => {
    const sem = c.valor_total + c.economia_rs;
    return (
      <View key={c.uc} style={{ gap: 4, marginTop: 6 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
          <Texto>{c.cidade}, {mesCurto(c.referencia)}</Texto>
          <Text style={{ color: "#fff", fontSize: 18, fontWeight: "700" }}>{reais(c.valor_total)}</Text>
        </View>
        <Barra pct={sem > 0 ? (c.valor_total / sem) * 100 : null} cor={COR.cinza} />
        <Texto pequeno suave>Sem o solar viria perto de {reais(sem)}. <Text style={{ color: COR.verde }}>Você economizou {reais(c.economia_rs)}.</Text></Texto>
        {c.pago_cheio_kwh > 0 ? <Texto pequeno cor={COR.solar}>Os créditos não cobriram tudo: {num(c.pago_cheio_kwh)} kWh foram pagos a preço cheio.</Texto> : null}
      </View>
    );
  });
}

/** conferiu = os avisos em aberto no servidor já chegaram */
function Saude({ d, avisos, semNoticia, conferiu }: { d: Leitura; avisos: Aviso[]; semNoticia: boolean; conferiu: boolean }) {
  const antiga = (d.delta_s ?? 0) > 900;
  const semDados = semNoticia || parou(avisos, d);
  const ok = (t: string, soGerando = false) => semDados ? "Sem informação" : soGerando && (antiga || d.p_ativa_total <= 100) ? "Conferida só durante a geração" : t;
  const partes = [
    { nome: "Comunicação com o inversor", ok: semNoticia ? "Sem informação" : antiga ? "Em pausa até o amanhecer" : "Funcionando", ids: ["stale", "offline", "sem_dados"] },
    { nome: "Funcionamento do inversor", ok: ok("Sem defeitos"), ids: ["fault", "sem_producao"] },
    { nome: "Temperatura do inversor", ok: ok(antiga ? "Normal" : `Normal (${num(d.temp_inversor)} °C)`), ids: ["temp"] },
    { nome: "Energia da rua", ok: ok(antiga || (d.v_l1 ?? 0) < 50 ? "Conferida só com o inversor ligado" : "Normal"), ids: ["v_grid", "freq"] },
    { nome: "Ligação das placas", ok: ok("Normal", true), ids: ["mppt", "string", "i_pv"] },
  ];
  const eDe = (a: Aviso, p: { ids: string[] }) => p.ids.some((id) => a.id.startsWith(id));
  const itens: { nome: string; ok: string; aviso?: Aviso }[] = [
    ...partes.map((p) => ({ nome: p.nome, ok: p.ok, aviso: avisos.find((a) => eDe(a, p)) })),
    ...avisos.filter((a) => !partes.some((p) => eDe(a, p))).map((a) => ({ nome: a.titulo, ok: "", aviso: a })), // o do servidor sem espaço, por exemplo
  ];
  const ruins = itens.filter((i) => i.aviso).length;
  const grave = itens.some((i) => i.aviso?.gravidade === "critical");
  return (
    <Cartao titulo="Está tudo bem com o sistema?" nota={semNoticia ? "Não dá para saber agora: o telefone está sem falar com o servidor." : grave ? "Não. Há um problema que precisa de ação." : ruins === 0 && !conferiu ? "Conferindo os avisos do servidor…" : ruins === 0 ? "Sim, nada precisa da sua atenção agora." : ruins === 1 ? "Quase tudo. Há 1 ponto para conferir." : `Há ${ruins} pontos para conferir.`}>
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
