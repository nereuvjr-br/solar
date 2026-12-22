// Adicionar contas de luz em PDF: escolhe os arquivos, mostra o que o servidor leu de cada um e só guarda quando a pessoa manda.
import { File } from "expo-file-system";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Text, View } from "react-native";

import {
  aoMudarFila, casaNova, escolher, filaAtual, guardar, junto, lerArquivos, lerDeNovo, limparFila, precisaConfirmar, querer, repeteQual, vaiGuardar, type Item,
} from "./envio";
import { mesLongo } from "./faturas";
import { dataBR, num, reais } from "./formato";
import type { FaturaLida, FaturasResumo } from "./tipos";
import { COR, Botao, Campo, Cartao, Chave, Medidas, Mensagem, Texto } from "./ui";

const contas = (n: number) => `${n} ${n === 1 ? "conta" : "contas"}`;
const kwh = (v: number | null) => (v == null ? "–" : `${num(v)} kWh`);

/** `resumo` são as contas que já estão no painel (null = ainda não vieram); `aoMudar` avisa que elas mudaram. */
export function EnviarConta({ resumo, aoMudar }: { resumo: FaturasResumo | null; aoMudar: () => void }) {
  const { itens, fazendo, parou, mudancas } = useSyncExternalStore(aoMudarFila, filaAtual);
  const [escolhendo, setEscolhendo] = useState(false);
  const [nenhum, setNenhum] = useState(false);
  const vistas = useRef(mudancas);
  useEffect(() => {
    if (vistas.current === mudancas) return;
    vistas.current = mudancas;
    aoMudar();
  }, [mudancas, aoMudar]);

  async function abrir() {
    setEscolhendo(true);
    setNenhum(false);
    const r = await File.pickFileAsync({ multipleFiles: true, mimeTypes: ["application/pdf"] }); // desistir ou falhar dá canceled
    setEscolhendo(false);
    if (r.canceled) { setNenhum(true); return; }
    if (itens.every((i) => i.estado === "guardada" || i.estado === "recusada")) limparFila(); // a lista anterior já acabou
    void escolher(r.result);
  }

  const unidades = resumo?.unidades ?? null;
  const prontas = itens.filter((i) => vaiGuardar(i, unidades));
  const quantas = (estado: Item["estado"]) => itens.filter((i) => i.estado === estado).length;
  const lidas = quantas("lida"), guardadas = quantas("guardada"), esperando = quantas("espera");
  const andando = 1 + itens.findIndex((i) => i.estado === "lendo" || i.estado === "guardando");

  return (
    <>
      <Botao texto="Adicionar contas (PDF)" vazio={itens.length > 0} carregando={escolhendo} aoTocar={() => void abrir()} />
      {itens.length === 0 ? (
        <Texto pequeno suave>{nenhum ? "Nenhum arquivo foi escolhido. " : ""}Escolha um ou mais PDFs da Energisa. Nada é guardado antes de você conferir.</Texto>
      ) : (
        <>
          <Cartao titulo={fazendo && andando ? `${fazendo === "lendo" ? "Lendo" : "Guardando"} o arquivo ${andando} de ${itens.length}…` : lidas ? "Confira antes de guardar" : "Contas em PDF"}>
            {guardadas ? <Mensagem ok texto={`${contas(guardadas)} no painel.`} /> : null}
            {lidas && !fazendo ? <Texto suave>{contas(lidas)} para conferir. Ainda não {lidas === 1 ? "está guardada" : "estão guardadas"}.</Texto> : null}
            {parou ? <Mensagem ok={false} texto={parou} /> : null}
            {parou && esperando ? <Texto pequeno suave>Os arquivos continuam na lista: não precisa escolher de novo.</Texto> : null}
            {!fazendo && esperando ? <Botao texto="Tentar de novo" aoTocar={() => void lerArquivos()} /> : null}
            {fazendo !== "guardando" ? <Botao pequeno vazio texto={!lidas && !esperando ? "Fechar esta lista" : guardadas ? "Fechar sem guardar o resto" : "Fechar sem guardar"} aoTocar={limparFila} /> : null}
          </Cartao>
          {itens.map((i, n) => <Arquivo key={i.id} i={i} nome={`Arquivo ${n + 1} de ${itens.length}`} itens={itens} resumo={resumo} ocupado={!!fazendo} />)}
          {prontas.length && fazendo !== "lendo" ? (
            <Botao texto={`Guardar ${contas(prontas.length)}`} carregando={fazendo === "guardando"} aoTocar={() => void guardar(prontas.map((i) => i.id))} />
          ) : null}
        </>
      )}
    </>
  );
}

function Arquivo({ i, nome, itens, resumo, ocupado }: { i: Item; nome: string; itens: Item[]; resumo: FaturasResumo | null; ocupado: boolean }) {
  const { estado, lida, erro } = i;
  const deQuem = lida ? `${lida.cidade}, ${mesLongo(lida.referencia)}` : "";
  const noTelefone = /\.pdf$/i.test(i.arquivo.name) ? i.arquivo.name : null; // às vezes o Android só dá um código
  return (
    <Cartao>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
        <Text style={{ color: COR.suave, fontSize: 12, flex: 1 }}>{nome}{!lida && noTelefone ? ` · ${noTelefone}` : ""}</Text>
        {estado === "lendo" || estado === "guardando" ? <ActivityIndicator size="small" color={COR.solar} /> : null}
      </View>
      {estado === "espera" ? <Texto pequeno suave>Esperando para ler.</Texto> : null}
      {estado === "recusada" ? (
        <>
          <Mensagem ok={false} texto={erro ?? ""} />
          <View style={{ flexDirection: "row" }}><Botao pequeno vazio texto="Ler de novo" aoTocar={() => void lerDeNovo(i.id)} /></View>
        </>
      ) : null}
      {estado === "senha" ? <Senha i={i} /> : null}
      {estado === "guardada" ? <Mensagem ok texto={`✓ ${deQuem}: ${lida?.nova ? "guardada" : "atualizada, no lugar da que já estava no painel"}.`} /> : null}
      {lida && (estado === "lida" || estado === "guardando") ? <Lida i={i} lida={lida} titulo={deQuem} itens={itens} resumo={resumo} ocupado={ocupado} /> : null}
    </Cartao>
  );
}

/** O que o servidor leu, para a pessoa comparar com a conta. */
function Lida({ i, lida, titulo, itens, resumo, ocupado }: { i: Item; lida: FaturaLida; titulo: string; itens: Item[]; resumo: FaturasResumo | null; ocupado: boolean }) {
  const unidades = resumo?.unidades ?? null;
  const confirmar = precisaConfirmar(i, unidades);
  const antiga = resumo?.faturas.find((f) => f.uc === lida.uc && f.referencia === lida.referencia);
  const repete = repeteQual(i, itens);
  const recados = [
    ...lida.avisos,
    repete ? `É da mesma casa e do mesmo mês do arquivo ${repete}. Fica valendo a última que for guardada.` : null,
    antiga && antiga.valor_total === lida.valor_total ? "Esta conta já está no painel. Guardar de novo só atualiza os números."
      : antiga || !lida.nova ? `O painel já tem uma conta desta casa neste mês${antiga ? `, de ${reais(antiga.valor_total)}` : ""}. Guardar troca uma pela outra.` : null,
    confirmar ? `Casa nova: a unidade ${lida.uc} ainda não está no painel. Confira se é sua.` : casaNova(i, unidades) ? `É a primeira conta da unidade ${lida.uc}.` : null,
  ].filter((r) => r !== null);
  return (
    <>
      <View>
        <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>{titulo}</Text>
        <Text style={{ color: "#fff", fontSize: 24, fontWeight: "700" }}>{reais(lida.valor_total)}</Text>
      </View>
      <Medidas itens={[
        ["Vencimento", lida.vencimento ? dataBR(lida.vencimento) : "–"],
        ["Consumo", kwh(lida.consumo_kwh)],
        ["Créditos usados", kwh(lida.compensado_kwh)],
        ...(lida.injetado_kwh != null ? [["Enviado para a rede", kwh(lida.injetado_kwh)] as [string, string]] : []),
        ["Créditos guardados", kwh(lida.saldo_kwh)],
      ]} />
      {recados.map((r) => <Texto key={r} pequeno cor={COR.solar}>{r}</Texto>)}
      {!ocupado ? (
        <Chave rotulo={confirmar ? "É minha: adicionar esta casa" : "Guardar esta conta"} valor={vaiGuardar(i, unidades)} aoMudar={(v) => querer(junto(i, itens, unidades), v)} />
      ) : null}
    </>
  );
}

function Senha({ i }: { i: Item }) {
  const [senha, setSenha] = useState("");
  const abrir = () => { if (senha.trim()) { setSenha(""); void lerDeNovo(i.id, senha.trim()); } };
  return (
    <>
      <Mensagem ok={false} texto={i.erro ?? ""} />
      <Campo rotulo="Senha do arquivo" value={senha} onChangeText={setSenha} onSubmitEditing={abrir} secureTextEntry autoComplete="off" returnKeyType="done"
        ajuda="Usada só para abrir o PDF. Não fica guardada." />
      <Botao texto="Abrir" aoTocar={abrir} />
    </>
  );
}
