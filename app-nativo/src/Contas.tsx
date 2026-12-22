// Contas de luz: adicionar os PDFs, quanto veio e quanto viria sem o solar, os vencimentos, os créditos entre as casas e cada mês
// explicado. As contas por mês são de faturas.ts, as mesmas do site.
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { api, Falhou, SemSessao } from "./api";
import { guardarCsv } from "./csv";
import { useDados } from "./dados";
import { EnviarConta } from "./EnviarConta";
import { composicao, mesLongo, porMes, vencimentos, type MesContas } from "./faturas";
import { dataBR, diaCurto, hojeISO, mesCurto, num, reais } from "./formato";
import { GraficoMeses } from "./graficos";
import type { Fatura, FaturasResumo } from "./tipos";
import { COR, Botao, Cartao, CopiaDe, Glossario, Medidas, Mensagem, Recolhido, Tela, Texto, Vazio } from "./ui";

const MESES_NA_TELA = 12; // no gráfico e nos créditos; a lista mês a mês e a planilha trazem todos
const maiuscula = (t: string) => t[0].toUpperCase() + t.slice(1);
const lista = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} e ${l.at(-1)}`);
const falta = (m: MesContas) => `a conta de ${lista(m.faltam.map((u) => u.cidade))}`;

export function Contas() {
  const { dados: f, erro, quando, carregando, recarregar } = useDados(api.faturas, 600_000, "faturas");
  return (
    <Tela titulo="Contas de luz" aoAtualizar={() => void recarregar()} atualizando={carregando}>
      <EnviarConta resumo={f} aoMudar={recarregar} />
      <CopiaDe quando={quando} erro={erro} />
      {!f ? <Vazio>{erro ?? "Carregando…"}</Vazio>
        : f.faturas.length === 0 ? <Vazio>Nenhuma conta ainda. Baixe os PDFs no site ou no aplicativo da Energisa e toque em “Adicionar contas (PDF)”.</Vazio>
        : <Conteudo r={f} aoMudar={recarregar} />}
    </Tela>
  );
}

function Conteudo({ r, aoMudar }: { r: FaturasResumo; aoMudar: () => Promise<void> }) {
  const meses = porMes(r);
  const completos = meses.filter((m) => m.completo);
  return (
    <>
      <UltimoMes atual={completos[0] ?? meses[0]} anterior={completos[1]} novo={meses[0]} />
      <Vencimentos faturas={r.faturas} />
      <Totais r={r} quantos={meses.length} />
      <PorMes completos={completos} />
      <Creditos r={r} meses={meses.slice(0, MESES_NA_TELA)} />
      <Text style={{ color: "#fff", fontSize: 18, fontWeight: "700", marginTop: 6 }}>Mês a mês</Text>
      {meses.map((m, i) => <Mes key={m.ref} m={m} r={r} aberto={i === 0} aoMudar={aoMudar} />)}
      <Planilha r={r} />
      <Glossario palavras={[
        ["Crédito", "A energia que as placas mandam para a rua volta como desconto na conta, inclusive na outra casa."],
        ["Preço cheio", "O que se paga por kWh quando não há crédito para abater."],
        ["Taxa pelo uso dos fios", "Quem gera a própria energia paga uma parte do uso da rede, definida em lei. Por isso o crédito não zera a conta."],
        ["Iluminação pública", "Taxa da prefeitura. Vem em toda conta e o solar não reduz."],
        ["Economia", "O desconto dos créditos menos a taxa dos fios. Não inclui a energia usada direto das placas durante o dia, então a economia real é maior."],
      ]} />
    </>
  );
}

// ─── Último mês ──────────────────────────────────────────────────────────────

function UltimoMes({ atual, anterior, novo }: { atual: MesContas; anterior?: MesContas; novo: MesContas }) {
  const dif = anterior ? atual.pago - anterior.pago : 0;
  return (
    <Cartao titulo={maiuscula(mesLongo(atual.ref))} nota={atual.faturas.length > 1 ? "As contas das casas somadas." : undefined}>
      <Text style={{ color: "#fff", fontSize: 34, fontWeight: "700" }}>{reais(atual.pago)}</Text>
      <BarraDupla pago={atual.pago} evitado={atual.economia} topo={atual.semSolar} />
      {atual.economia > 0 ? (
        <>
          <Texto cor={COR.verde}>O solar evitou {reais(atual.economia)} neste mês.</Texto>
          <Texto suave>Sem ele, {atual.faturas.length > 1 ? "as contas somariam" : "a conta seria de"} {reais(atual.semSolar)}.</Texto>
        </>
      ) : <Texto suave>Os créditos do solar não baixaram o valor neste mês.</Texto>}
      {!atual.completo ? <Texto pequeno cor={COR.solar}>Falta {falta(atual)}. Os valores são só do que já está aqui.</Texto>
        : novo.ref !== atual.ref ? <Texto pequeno cor={COR.solar}>{maiuscula(mesLongo(novo.ref))} ainda não aparece aqui porque falta {falta(novo)}.</Texto> : null}
      {anterior ? (
        <View style={{ borderTopColor: COR.borda, borderTopWidth: 1, paddingTop: 10, marginTop: 4, gap: 8 }}>
          <Text style={{ color: "#fff", fontSize: 14, fontWeight: "700" }}>
            {Math.abs(dif) < 5 ? `Quase igual a ${mesLongo(anterior.ref)}` : `${reais(Math.abs(dif))} a ${dif > 0 ? "mais" : "menos"} que em ${mesLongo(anterior.ref)}`}
          </Text>
          <Texto pequeno suave>O que mudou:</Texto>
          <Mudanca nome="Energia que as placas mandaram para a rede" a={anterior.injetado} b={atual.injetado} subirEBom />
          <Mudanca nome="Energia que as casas puxaram da rede" a={anterior.consumo} b={atual.consumo} />
          <Mudanca nome="Energia sem crédito, paga a preço cheio" a={anterior.semCredito} b={atual.semCredito} />
        </View>
      ) : null}
    </Cartao>
  );
}

function Mudanca({ nome, a, b, subirEBom = false }: { nome: string; a: number; b: number; subirEBom?: boolean }) {
  const dif = Math.round(b) - Math.round(a);
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      <Text style={{ width: 16, textAlign: "center", fontSize: 13, lineHeight: 20, color: dif === 0 ? COR.suave : dif > 0 === subirEBom ? COR.verde : COR.solar }}>{dif === 0 ? "=" : dif > 0 ? "▲" : "▼"}</Text>
      <View style={{ flex: 1 }}>
        <Texto>{nome}</Texto>
        <Texto pequeno suave>{dif === 0 ? `${num(b)} kWh nos dois meses` : `de ${num(a)} para ${num(b)} kWh`}</Texto>
      </View>
    </View>
  );
}

/** Uma barra com duas partes: o que foi pago e o que o solar evitou. `topo` é o valor que enche a largura toda. */
function BarraDupla({ pago, evitado, topo, altura = 10 }: { pago: number; evitado: number; topo: number; altura?: number }) {
  const a = Math.max(pago, 0), b = Math.max(evitado, 0), resto = Math.max(topo - a - b, 0);
  const parte = (v: number, cor?: string, ponta = 0) => (v > 0 ? <View style={{ flex: (v / (a + b + resto)) * 100, backgroundColor: cor, borderTopRightRadius: ponta, borderBottomRightRadius: ponta }} /> : null);
  return (
    <View style={{ flexDirection: "row", gap: 2, height: altura }}>
      {parte(a, COR.cinza, b > 0 ? 0 : 4)}
      {parte(b, COR.verde, 4)}
      {parte(resto)}
    </View>
  );
}

// ─── Vencimentos, totais e gráfico ───────────────────────────────────────────

function Vencimentos({ faturas }: { faturas: Fatura[] }) {
  const proximos = vencimentos(faturas, hojeISO());
  return (
    <Cartao titulo="Próximos vencimentos" nota="O painel não sabe quais contas já foram pagas.">
      {proximos.length === 0 ? <Texto suave>Nenhuma conta a vencer entre as que estão aqui.</Texto> : proximos.map(({ f, dias }) => (
        <View key={f.uc + f.referencia} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12, paddingVertical: 4 }}>
          <View style={{ flex: 1 }}>
            <Texto>{f.cidade}</Texto>
            <Texto pequeno suave={dias > 5} cor={dias <= 5 ? COR.solar : undefined}>{diaCurto(f.vencimento)}, {dias === 0 ? "hoje" : dias === 1 ? "amanhã" : `em ${dias} dias`}</Texto>
          </View>
          <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>{reais(f.valor_total)}</Text>
        </View>
      ))}
    </Cartao>
  );
}

function Totais({ r, quantos }: { r: FaturasResumo; quantos: number }) {
  const t = r.totais, n = t.meses.length, saldo = r.saldo_atual_kwh;
  const guardados: [string, string, string] = ["Créditos guardados", `${num(saldo)} kWh`, saldo > 0 ? "Vão abater as próximas contas." : "A reserva acabou. O que faltar no próximo mês será pago a preço cheio."];
  if (n === 0) return <Cartao titulo="Totais" nota="Os totais aparecem quando houver um mês com a conta de todas as casas."><Medidas itens={[guardados]} /></Cartao>;
  return (
    <Cartao titulo={n === 1 ? `Totais de ${mesCurto(t.meses[0])}` : `Totais de ${mesCurto(t.meses[0])} a ${mesCurto(t.meses[n - 1])}`}
      nota={n < quantos ? `Só entram os meses com a conta de todas as casas: ${n} de ${quantos}.` : undefined}>
      <Medidas itens={[
        ["Você economizou", reais(t.economia_rs), `Em média, ${reais(t.economia_rs / n)} por mês`],
        ["Você pagou", reais(t.pago_rs), `Sem o solar seriam ${reais(t.pago_rs + t.economia_rs)}`],
        guardados,
        ["Energia enviada para a rede", `${num(t.injetado_kwh)} kWh`],
        ["Energia puxada da rede", `${num(t.consumo_kwh)} kWh`],
        ["Créditos usados", `${num(t.compensado_kwh)} kWh`],
        ["Energia paga a preço cheio", `${num(t.pago_cheio_kwh)} kWh`],
      ]} />
    </Cartao>
  );
}

function PorMes({ completos }: { completos: MesContas[] }) {
  const meses = completos.slice(0, MESES_NA_TELA).reverse();
  return (
    <Cartao titulo="Pago e economizado em cada mês" nota={`Em reais. A coluna inteira é quanto viria sem o solar.${completos.length > meses.length ? ` Aqui estão os ${meses.length} meses mais recentes.` : ""}`}>
      {meses.length === 0 ? <Vazio>Adicione a conta de todas as casas do mesmo mês para comparar.</Vazio> : (
        <GraficoMeses meses={meses.map((m) => mesCurto(m.ref))} texto={reais} series={[
          { nome: "Você pagou", cor: COR.cinza, pilha: "mes", valores: meses.map((m) => m.pago) },
          { nome: "O solar evitou", cor: COR.verde, pilha: "mes", valores: meses.map((m) => m.economia) },
        ]} />
      )}
    </Cartao>
  );
}

// ─── Créditos entre as casas ─────────────────────────────────────────────────

function Creditos({ r, meses }: { r: FaturasResumo; meses: MesContas[] }) {
  const cidades = (papel: Fatura["papel"]) => lista(r.unidades.filter((u) => u.papel === papel).map((u) => u.cidade));
  const de = cidades("geradora"), para = cidades("recebedora");
  if (!de || !para) return null;
  const soma = (m: MesContas, papel: Fatura["papel"], campo: "sobra_kwh" | "recebido_kwh" | "saldo_kwh") => {
    const l = m.faturas.filter((f) => f.papel === papel && f[campo] != null);
    return l.length ? l.reduce((t, f) => t + Math.max(f[campo]!, 0), 0) : null;
  };
  const linhas = meses.map((m) => ({ mes: mesCurto(m.ref), foi: soma(m, "geradora", "sobra_kwh"), chegou: soma(m, "recebedora", "recebido_kwh"), guardou: soma(m, "recebedora", "saldo_kwh") }));
  const ultima = linhas.find((l) => l.foi != null || l.chegou != null);
  const fileira = (c: [string, string, string, string], forte = false) => (
    <View key={c[0]} style={{ flexDirection: "row", paddingVertical: 6, borderTopColor: COR.borda, borderTopWidth: forte ? 0 : 1 }}>
      {c.map((t, i) => <Text key={i} style={{ flex: i ? 1 : 0.8, color: forte ? COR.suave : i ? "#fff" : COR.cinza, fontSize: forte ? 12 : 13, textAlign: i ? "right" : "left" }}>{t}</Text>)}
    </View>
  );
  return (
    <Recolhido titulo="Créditos entre as casas" resumo={ultima ? (
      <Texto suave>{ultima.mes}: {[ultima.foi != null ? `sobraram ${num(ultima.foi)} kWh de ${de}` : "", ultima.chegou != null ? `chegaram ${num(ultima.chegou)} kWh em ${para}` : ""].filter(Boolean).join(" e ")}.</Texto>
    ) : undefined}>
      <View>
        {fileira(["Mês", "Enviados", "Recebidos", "Guardados"], true)}
        {linhas.map((l) => fileira([l.mes, num(l.foi), num(l.chegou), num(l.guardou)]))}
      </View>
      <Texto pequeno suave>Em kWh. Enviados: o que sobrou em {de} depois de abater a própria conta. Recebidos: o crédito novo que entrou na conta de {para}; só dá para saber com duas contas seguidas. Guardados: o que ficou em {para} para os próximos meses.</Texto>
    </Recolhido>
  );
}

// ─── Mês a mês ───────────────────────────────────────────────────────────────

function Mes({ m, r, aberto, aoMudar }: { m: MesContas; r: FaturasResumo; aberto: boolean; aoMudar: () => Promise<void> }) {
  return (
    <Recolhido titulo={maiuscula(mesLongo(m.ref))} aberto={aberto} resumo={
      <>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
          <Text style={{ color: "#fff", fontSize: 18, fontWeight: "700" }}>{reais(m.pago)}</Text>
          <Text style={{ color: COR.verde, fontSize: 13 }}>Economia {reais(m.economia)}</Text>
        </View>
        <BarraDupla pago={m.pago} evitado={m.economia} topo={m.semSolar} altura={8} />
        {!m.completo ? <Texto pequeno cor={COR.solar}>Falta {falta(m)} neste mês.</Texto> : null}
      </>
    }>
      {m.faturas.map((f) => <UmaConta key={f.uc} f={f} r={r} aoMudar={aoMudar} />)}
    </Recolhido>
  );
}

function UmaConta({ f, r, aoMudar }: { f: Fatura; r: FaturasResumo; aoMudar: () => Promise<void> }) {
  const [removendo, setRemovendo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const outras = r.unidades.filter((u) => u.papel === "recebedora").map((u) => u.cidade);
  const sobra = f.sobra_kwh && f.sobra_kwh > 0 ? num(f.sobra_kwh) : null;
  const historia = [`A casa puxou ${num(f.consumo_kwh)} kWh da rede${f.dias ? ` em ${f.dias} dias, cerca de ${num(f.consumo_kwh / f.dias)} por dia` : ""}.`];
  if (f.papel === "geradora") {
    historia.push(`As placas mandaram ${num(f.injetado_kwh)} kWh para a rede. ${num(f.compensado_kwh)} kWh abateram esta conta${!sobra ? "" : outras.length ? ` e ${sobra} foram para ${lista(outras)}` : ` e sobraram ${sobra} kWh de crédito`}.`);
  } else {
    historia.push(f.compensado_kwh > 0 ? `Os créditos abateram ${num(f.compensado_kwh)} kWh.` : "Nenhum crédito abateu esta conta.");
  }
  const guardados = f.saldo_kwh == null ? null : f.saldo_kwh > 0 ? `${num(f.saldo_kwh)} kWh ficaram guardados` : "nenhum crédito ficou guardado";
  if (f.recebido_kwh != null) historia.push(`Neste mês chegaram ${num(f.recebido_kwh)} kWh de crédito novo${guardados ? ` e ${guardados}` : ""}.`);
  else if (guardados) historia.push(`${maiuscula(guardados)} para os próximos meses.`);
  if (f.autoconsumo_kwh != null) historia.push(`Durante o dia, a casa usou mais ${num(f.autoconsumo_kwh)} kWh direto das placas, sem pagar nada por eles.`);

  async function remover() {
    setRemovendo(true);
    setErro(null);
    try {
      await api.excluirFatura(f.uc, f.referencia);
      await aoMudar();
    } catch (e) {
      if (e instanceof Falhou && e.status === 404) await aoMudar(); // já não estava lá
      else if (!(e instanceof SemSessao)) setErro(e instanceof Falhou ? e.message : "Não deu certo. Tente de novo.");
    } finally {
      setRemovendo(false);
    }
  }
  const perguntar = () => Alert.alert(`Remover a conta de ${f.cidade}, ${mesLongo(f.referencia)}?`,
    `Ela é de ${reais(f.valor_total)}, da unidade ${f.uc}. Sai dos totais e dos gráficos. O PDF no seu telefone não é apagado, e dá para adicionar a conta de novo.`, [
      { text: "Cancelar", style: "cancel" },
      { text: "Remover", style: "destructive", onPress: () => void remover() },
    ]);

  return (
    <View style={{ borderTopColor: COR.borda, borderTopWidth: 1, paddingTop: 12, marginTop: 4, gap: 8 }}>
      <View>
        <Text style={{ color: "#fff", fontSize: 15, fontWeight: "700" }}>{f.cidade}</Text>
        <Texto pequeno suave>Unidade {f.uc} · {f.papel === "geradora" ? "casa com as placas" : "recebe créditos"} · vence em {dataBR(f.vencimento)}</Texto>
      </View>
      {historia.map((h) => <Texto key={h}>{h}</Texto>)}
      {f.pago_cheio_kwh > 0 ? <Texto cor={COR.solar}>Faltou crédito para {num(f.pago_cheio_kwh)} kWh, pagos a preço cheio.</Texto> : null}
      <Texto pequeno suave>Como se chegou ao valor:</Texto>
      <Medidas itens={[
        ...composicao(f).map((p): [string, string, string?] => [p.nome, p.valor < 0 ? `− ${reais(-p.valor)}` : reais(p.valor), p.nota]),
        ["Total da conta", reais(f.valor_total)],
      ]} />
      {erro ? <Mensagem ok={false} texto={erro} /> : null}
      <View style={{ flexDirection: "row" }}><Botao pequeno vazio perigo texto="Remover esta conta" carregando={removendo} aoTocar={perguntar} /></View>
    </View>
  );
}

// ─── Planilha ────────────────────────────────────────────────────────────────

function Planilha({ r }: { r: FaturasResumo }) {
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  async function salvar() {
    setSalvando(true);
    setMsg(null);
    try {
      const feito = await guardarCsv(r);
      if (feito) setMsg({ ok: true, texto: `Arquivo ${feito.nome} guardado na pasta ${feito.pasta || "escolhida"}.` });
    } catch {
      setMsg({ ok: false, texto: "Não consegui gravar nessa pasta. Tente outra, como Documentos." });
    } finally {
      setSalvando(false);
    }
  }
  return (
    <Cartao titulo="Contas em planilha" nota="Um arquivo CSV com todas as contas, para abrir no Excel. Escolha uma pasta, como Documentos: o Android não deixa usar a Download inteira, só uma pasta dentro dela.">
      {msg ? <Mensagem ok={msg.ok} texto={msg.texto} /> : null}
      <Botao vazio texto="Salvar planilha (CSV)" carregando={salvando} aoTocar={() => void salvar()} />
    </Cartao>
  );
}
