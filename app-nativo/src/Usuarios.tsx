// Usuários (só o master): quem tem acesso, criar, trocar o PIN de alguém e excluir.
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { api, Falhou } from "./api";
import { useDados } from "./dados";
import type { Eu, Usuario } from "./tipos";
import { COR, Botao, Campo, Cartao, CopiaDe, Mensagem, Tela, Texto, Vazio, Voltar } from "./ui";

const erroDe = (e: unknown) => (e instanceof Falhou ? e.message : "Não deu certo. Tente de novo.");
const quando = (u: Usuario) => (u.ultimo_acesso ? `Último login em ${u.ultimo_acesso.slice(8, 10)}/${u.ultimo_acesso.slice(5, 7)} às ${u.ultimo_acesso.slice(11, 16)}` : "Nunca entrou");

export function Usuarios({ eu, aoVoltar }: { eu: Eu; aoVoltar: () => void }) {
  const { dados, erro, quando: copiaDe, carregando, recarregar } = useDados(api.usuarios, 0, "usuarios");
  return (
    <Tela titulo="Usuários" direita={<Voltar aoVoltar={aoVoltar} />} aoAtualizar={() => void recarregar()} atualizando={carregando}>
      <Texto suave>Só você, como administrador, cria e exclui usuários. Os outros usam o resto do painel e trocam o próprio PIN.</Texto>
      <CopiaDe quando={copiaDe} erro={erro} />
      <Cartao titulo="Quem tem acesso">
        {!dados ? <Vazio>{erro ?? "Carregando…"}</Vazio> : dados.usuarios.map((u) => (
          <Linha key={u.id} u={u} sou={u.id === eu.id} aoMudar={() => void recarregar()} />
        ))}
      </Cartao>
      <Novo aoCriar={() => void recarregar()} />
    </Tela>
  );
}

function Linha({ u, sou, aoMudar }: { u: Usuario; sou: boolean; aoMudar: () => void }) {
  const [trocando, setTrocando] = useState(false);
  const [pin, setPin] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  async function salvar() {
    try { await api.definirPin(u.id, pin); setMsg({ ok: true, texto: "PIN alterado. Essa pessoa precisa entrar de novo." }); setPin(""); setTrocando(false); }
    catch (e) { setMsg({ ok: false, texto: erroDe(e) }); }
  }
  const excluir = () => Alert.alert(`Excluir ${u.login}?`, "O acesso acaba na hora.", [
    { text: "Cancelar", style: "cancel" },
    { text: "Excluir", style: "destructive", onPress: async () => { try { await api.excluirUsuario(u.id); aoMudar(); } catch (e) { setMsg({ ok: false, texto: erroDe(e) }); } } },
  ]);

  return (
    <View style={{ borderTopColor: COR.borda, borderTopWidth: 1, paddingVertical: 10, gap: 8 }}>
      <View>
        <Text style={{ color: "#fff", fontSize: 15, fontWeight: "700" }}>{u.login}{u.master ? "  (administrador)" : ""}{sou ? "  (você)" : ""}</Text>
        <Texto pequeno suave>{quando(u)}</Texto>
      </View>
      {!sou && !trocando ? (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Botao pequeno vazio texto="Novo PIN" aoTocar={() => { setTrocando(true); setMsg(null); }} />
          <Botao pequeno vazio perigo texto="Excluir" aoTocar={excluir} />
        </View>
      ) : null}
      {trocando ? (
        <View style={{ gap: 8 }}>
          <Campo rotulo={`Novo PIN para ${u.login}`} value={pin} onChangeText={(t) => setPin(t.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" secureTextEntry maxLength={6} ajuda="6 números" />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Botao pequeno texto="Salvar PIN" aoTocar={() => void salvar()} />
            <Botao pequeno vazio texto="Cancelar" aoTocar={() => { setTrocando(false); setPin(""); }} />
          </View>
        </View>
      ) : null}
      {msg ? <Mensagem ok={msg.ok} texto={msg.texto} /> : null}
    </View>
  );
}

function Novo({ aoCriar }: { aoCriar: () => void }) {
  const [login, setLogin] = useState("");
  const [pin, setPin] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  async function criar() {
    try { await api.criarUsuario(login.trim(), pin); setMsg({ ok: true, texto: "Usuário criado." }); setLogin(""); setPin(""); aoCriar(); }
    catch (e) { setMsg({ ok: false, texto: erroDe(e) }); }
  }
  return (
    <Cartao titulo="Novo usuário">
      <Campo rotulo="Usuário" value={login} onChangeText={setLogin} ajuda="Um nome curto ou o e-mail" />
      <Campo rotulo="PIN" value={pin} onChangeText={(t) => setPin(t.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" secureTextEntry maxLength={6} ajuda="6 números" />
      {msg ? <Mensagem ok={msg.ok} texto={msg.texto} /> : null}
      <Botao texto="Criar usuário" aoTocar={() => void criar()} />
    </Cartao>
  );
}
