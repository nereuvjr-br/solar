// Avisos: o que está errado agora (pela leitura mais recente e pelo que o servidor tem em aberto) e o histórico guardado no servidor,
// com o que significa e o que fazer.
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { emAberto } from "./alertas";
import { api, Falhou, SemSessao } from "./api";
import { useDados, useLeitura } from "./dados";
import { COR_AVISO, AvisoCartao, useAvisos } from "./Inicio";
import { agrupar, periodoDe, quando as quandoFoi, type Grupo } from "./regrasAvisos";
import { pararLembretes, semLembrete } from "./tarefa";
import { gravidadeDe, medidaDe, textoDe } from "./textosAvisos";
import type { AvisoServidor } from "./tipos";
import { Botao, COR, Cartao, CopiaDe, Medidas, Mensagem, Opcoes, Tela, Texto, Vazio } from "./ui";

type Filtro = "todos" | "nao_lidos" | "ativos" | "graves";
const VALE: Record<Filtro, (a: AvisoServidor) => boolean> = {
  todos: () => true, nao_lidos: (a) => !a.lido, ativos: (a) => !a.resolved, graves: (a) => gravidadeDe(a) === "critical",
};
const NENHUM: Record<Filtro, string> = {
  todos: "Nenhum aviso registrado.", nao_lidos: "Todos os avisos foram lidos.", ativos: "Nenhum problema em aberto.", graves: "Nenhum aviso grave.",
};
const PASSO = 30;
/** onde = a chave do grupo em que o recado aparece; "" = no alto do histórico */
type Recado = { onde: string; ok: boolean; texto: string };

/** abrirId = o aviso da notificação que a pessoa tocou */
export function Avisos({ aoLer, abrirId }: { aoLer: () => void; abrirId?: number | null }) {
  const leitura = useLeitura();
  const { dados, erro, carregando, recarregar, quando } = useDados(() => api.avisosRecentes(200), 60_000, "avisos-200");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [aberto, setAberto] = useState<string | null>(null);
  const [limite, setLimite] = useState(PASSO);
  const [marcando, setMarcando] = useState(false);
  const [msg, setMsg] = useState<Recado | null>(null);
  const [buscado, setBuscado] = useState<AvisoServidor | null | undefined>(undefined); // o aviso tocado que não está na lista; null = o servidor não o tem
  const [calados, setCalados] = useState<number[]>([]); // os que este telefone não repete mais

  const lista = dados?.alertas ?? [];
  const semNoticia = leitura.quando !== null;
  const emVigor = useAvisos(leitura.d, semNoticia, quando ? undefined : dados?.alertas); // a lista guardada no telefone não diz nada sobre agora
  const tocado = lista.find((a) => a.id === abrirId) ?? buscado;
  const falta = !!abrirId && !!dados && !lista.some((a) => a.id === abrirId);
  useEffect(() => {
    if (!falta || !abrirId) return;
    let vivo = true;
    api.avisosPorIds([abrirId]).then((r) => { if (vivo) setBuscado(r[0] ?? null); }).catch(() => {}); // sem resposta não dá para dizer que sumiu
    return () => { vivo = false; };
  }, [falta, abrirId, dados]);
  const verCalados = () => semLembrete().then(setCalados).catch(() => {});
  useEffect(() => { void verCalados(); }, [dados]);

  const agora = new Date();
  const grupos = agrupar(lista.filter(VALE[filtro]));
  const ativos = lista.filter(VALE.ativos).length, naoLidos = dados?.total_nao_lidos ?? 0;

  /** Marca no servidor e para os lembretes deste telefone. */
  async function marcar(onde: string, ids: number[], fazer: () => Promise<unknown>, restam: number, texto: string) {
    setMarcando(true);
    setMsg(null);
    try {
      await fazer();
      void pararLembretes(ids).then(verCalados).catch(() => {});
      await recarregar();
      if (restam <= 0) aoLer();
      setMsg({ onde, ok: true, texto });
    } catch (e) {
      if (!(e instanceof SemSessao)) setMsg({ onde, ok: false, texto: `Não marcou como lido. ${e instanceof Falhou ? e.message : "Tente de novo."}` });
    }
    setMarcando(false);
  }
  const lerTodos = () => marcar("", lista.map((a) => a.id), api.lerTodosAvisos, 0, "Todos marcados como lidos.");
  const lerGrupo = (g: Grupo) => {
    const ids = g.avisos.filter((a) => !a.lido).map((a) => a.id);
    return marcar(g.chave, ids, () => api.lerAviso(ids), naoLidos - ids.length, "Marcado como lido.");
  };
  const calar = (g: Grupo) => marcar(g.chave, g.avisos.map((a) => a.id), async () => {}, 1, "Lembretes parados neste telefone.");

  return (
    <Tela titulo="Avisos" aoAtualizar={() => { setMsg(null); void recarregar(); void leitura.recarregar(); }} atualizando={carregando}>
      <CopiaDe quando={quando ?? leitura.quando} erro={erro ?? leitura.erro} />

      {abrirId ? (
        <Cartao titulo={tocado ? textoDe(tocado).titulo : "O aviso que você tocou"} estilo={{ borderColor: tocado ? COR_AVISO[gravidadeDe(tocado)] : COR.borda }}>
          {tocado ? <Detalhe g={agrupar([tocado])[0]} agora={agora} calados={calados} marcando={marcando} msg={msg} aoLer={lerGrupo} aoCalar={calar} />
            : <Texto suave>{tocado === null ? "Este aviso não está mais no servidor." : erro ?? "Carregando…"}</Texto>}
        </Cartao>
      ) : null}

      <Cartao titulo="Agora" nota="O que a usina está mostrando neste momento.">
        {emVigor.length ? null : <Texto suave>{
          !leitura.d || !dados ? leitura.erro ?? erro ?? "Carregando…"
            : semNoticia || quando ? "Sem falar com o servidor, não dá para saber como a usina está agora."
            : lista.some(emAberto) ? "A última leitura já está normal. O aviso em andamento se encerra sozinho em alguns minutos."
            : "Nada para conferir. Tudo certo com a usina. ✅"
        }</Texto>}
      </Cartao>
      {emVigor.map((a) => <AvisoCartao key={a.id} a={a} />)}

      <Cartao titulo="Histórico" nota={dados ? (naoLidos ? `${naoLidos} ainda não lido${naoLidos > 1 ? "s" : ""}. Toque em um aviso para ver o que fazer.` : "Tudo lido. Toque em um aviso para ver o que fazer.") : undefined}>
        <Opcoes<Filtro> valor={filtro} aoMudar={(f) => { setFiltro(f); setAberto(null); setLimite(PASSO); }} opcoes={[
          ["todos", "Todos"], ["nao_lidos", naoLidos ? `Não lidos (${naoLidos})` : "Não lidos"], ["ativos", ativos ? `Ativos (${ativos})` : "Ativos"], ["graves", "Graves"],
        ]} />
        {naoLidos > 0 ? (
          <Pressable onPress={() => void lerTodos()} disabled={marcando} accessibilityRole="button" style={{ alignSelf: "flex-start", paddingVertical: 6, opacity: marcando ? 0.5 : 1 }}>
            <Text style={{ color: COR.solar, fontSize: 14, fontWeight: "600" }}>Marcar todos como lidos</Text>
          </Pressable>
        ) : null}
        {msg?.onde === "" ? <Mensagem ok={msg.ok} texto={msg.texto} /> : null}
        {!dados ? <Vazio>{erro ?? "Carregando…"}</Vazio> : grupos.length === 0 ? <Vazio>{NENHUM[filtro]}</Vazio> : grupos.slice(0, limite).map((g) => {
          const abre = aberto === g.chave;
          return (
            <View key={g.chave} style={{ borderTopColor: COR.borda, borderTopWidth: 1, paddingVertical: 10, gap: 8 }}>
              <Pressable onPress={() => setAberto(abre ? null : g.chave)} accessibilityRole="button" accessibilityState={{ expanded: abre }} style={{ gap: 2, opacity: g.lido && !abre ? 0.65 : 1 }}>
                <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: COR_AVISO[g.severity] }} />
                  <Text style={{ color: "#fff", fontSize: 14, fontWeight: g.lido ? "400" : "700", flex: 1 }}>{textoDe(g.avisos[0]).titulo}</Text>
                  <Text style={{ color: COR.solar, fontSize: 16, fontWeight: "700" }}>{abre ? "−" : "+"}</Text>
                </View>
                <Texto pequeno cor={g.fim === null ? COR_AVISO[g.severity] : COR.apagado}>{periodoDe(g, agora)}{g.fim === null ? " · em andamento" : " · resolvido"}</Texto>
              </Pressable>
              {abre ? <Detalhe g={g} agora={agora} calados={calados} marcando={marcando} msg={msg} aoLer={lerGrupo} aoCalar={calar} /> : null}
            </View>
          );
        })}
        {grupos.length > limite ? <Botao vazio pequeno texto="Mostrar mais" aoTocar={() => setLimite(limite + PASSO)} /> : null}
      </Cartao>
    </Tela>
  );
}

const inicial = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** O que significa, o que fazer, quando começou e quando terminou. */
function Detalhe({ g, agora, calados, marcando, msg, aoLer, aoCalar }: { g: Grupo; agora: Date; calados: number[]; marcando: boolean; msg: Recado | null; aoLer: (g: Grupo) => void; aoCalar: (g: Grupo) => void }) {
  const a = g.avisos[0], t = textoDe(a), medida = medidaDe(a);
  const grave = g.fim === null && g.severity === "critical";
  const lembra = grave && g.avisos.some((x) => !x.resolved && !calados.includes(x.id));
  return (
    <View style={{ gap: 8 }}>
      <Texto suave>{t.significa}</Texto>
      {t.fazer ? <Texto><Text style={{ fontWeight: "700" }}>O que fazer: </Text>{t.fazer}</Texto> : null}
      <Medidas itens={[
        ["Começou", inicial(quandoFoi(g.inicio, agora))],
        ["Terminou", g.fim === null ? "Ainda não" : inicial(quandoFoi(g.fim, agora))],
        ...(g.vezes > 1 ? [["Quantas vezes", String(g.vezes)] as [string, string]] : []),
        ...(medida ? [["Medida", medida] as [string, string]] : []),
      ]} />
      {!g.lido ? <Botao vazio pequeno texto="Marcar como lido" carregando={marcando} aoTocar={() => aoLer(g)} />
        : lembra ? <Botao vazio pequeno texto="Parar os lembretes neste telefone" carregando={marcando} aoTocar={() => aoCalar(g)} /> : null}
      {lembra ? <Texto pequeno cor={COR.apagado}>Enquanto não se resolver, este telefone toca de novo de tempos em tempos durante o dia. Para ele parar de repetir, toque em {g.lido ? "Parar os lembretes neste telefone" : "Marcar como lido"}.</Texto>
        : grave ? <Texto pequeno cor={COR.apagado}>Este telefone não vai mais repetir este aviso.</Texto> : null}
      {msg?.onde === g.chave ? <Mensagem ok={msg.ok} texto={msg.texto} /> : null}
    </View>
  );
}
