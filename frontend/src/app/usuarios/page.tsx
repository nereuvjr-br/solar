"use client";
// src/app/usuarios/page.tsx — Quem pode entrar no painel

import { useState } from "react";
import useSWR from "swr";
import { api } from "@/lib/api";
import { dataBR } from "@/lib/format";
import { useEu } from "@/components/Acesso";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { Usuario } from "@/types/telemetry";

type Aviso = { ok: boolean; texto: string } | null;

function Secao({ titulo, texto, children }: { titulo: string; texto?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900 p-5">
      <h2 className="text-base font-semibold text-slate-100">{titulo}</h2>
      {texto && <p className="text-sm text-slate-400 mt-1">{texto}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Mensagem({ aviso }: { aviso: Aviso }) {
  return aviso && <p role={aviso.ok ? "status" : "alert"} className={`text-sm ${aviso.ok ? "text-emerald-300" : "text-red-300"}`}>{aviso.texto}</p>;
}

/** Envia um formulário e guarda a mensagem de sucesso ou erro */
function useEnvio() {
  const [aviso, setAviso] = useState<Aviso>(null);
  const [enviando, setEnviando] = useState(false);
  async function enviar(acao: () => Promise<unknown>, sucesso: string): Promise<boolean> {
    setEnviando(true);
    setAviso(null);
    try {
      await acao();
      setAviso({ ok: true, texto: sucesso });
      return true;
    } catch (e) {
      setAviso({ ok: false, texto: (e as Error).message });
      return false;
    } finally {
      setEnviando(false);
    }
  }
  return { aviso, enviando, enviar };
}

function Linha({ u, sou, recarregar }: { u: Usuario; sou: boolean; recarregar: () => void }) {
  const [acao, setAcao] = useState<"senha" | "excluir" | null>(null);
  const [senha, setSenha] = useState("");
  const { aviso, enviando, enviar } = useEnvio();

  return (
    <li className="py-3 space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          <p className="text-sm text-slate-100 break-all">{u.login}{u.master && <span className="text-slate-400"> (administrador)</span>}{sou && <span className="text-slate-400"> (você)</span>}</p>
          <p className="text-xs text-slate-400">{u.ultimo_acesso ? `Último login em ${dataBR(u.ultimo_acesso)} às ${u.ultimo_acesso.slice(11, 16)}` : "Nunca entrou"}</p>
        </div>
        {!sou && acao === null && (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setAcao("senha")}>Novo PIN</Button>
            <Button size="sm" variant="secondary" onClick={() => setAcao("excluir")}>Excluir</Button>
          </div>
        )}
      </div>
      {acao === "senha" && (
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          if (await enviar(() => api.definirSenha(u.id, senha), "PIN alterado. Essa pessoa precisa entrar de novo.")) { setAcao(null); setSenha(""); }
        }}>
          <Input label={`Novo PIN para ${u.login}`} type="password" autoComplete="new-password" inputMode="numeric" maxLength={6} required autoFocus value={senha}
            onChange={(e) => setSenha(e.target.value)} hint="6 números" />
          <div className="flex gap-2">
            <Button size="sm" type="submit" loading={enviando}>Salvar PIN</Button>
            <Button size="sm" type="button" variant="secondary" onClick={() => { setAcao(null); setSenha(""); }}>Cancelar</Button>
          </div>
        </form>
      )}
      {acao === "excluir" && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-slate-300 mr-2">Excluir {u.login}? O acesso acaba na hora.</p>
          <Button size="sm" variant="danger" loading={enviando}
            onClick={async () => { if (await enviar(() => api.excluirUsuario(u.id), "")) recarregar(); }}>Excluir</Button>
          <Button size="sm" variant="secondary" onClick={() => setAcao(null)}>Cancelar</Button>
        </div>
      )}
      <Mensagem aviso={aviso} />
    </li>
  );
}

function Novo({ recarregar }: { recarregar: () => void }) {
  const [login, setLogin] = useState("");
  const [senha, setSenha] = useState("");
  const { aviso, enviando, enviar } = useEnvio();
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      if (await enviar(() => api.criarUsuario(login, senha), "Usuário criado.")) { setLogin(""); setSenha(""); recarregar(); }
    }}>
      <div className="grid sm:grid-cols-2 gap-4">
        <Input label="Usuário" required autoComplete="off" autoCapitalize="none" spellCheck={false} value={login} onChange={(e) => setLogin(e.target.value)} hint="Um nome curto ou o e-mail" />
        <Input label="PIN" type="password" required autoComplete="new-password" inputMode="numeric" maxLength={6} value={senha} onChange={(e) => setSenha(e.target.value)} hint="6 números" />
      </div>
      <Mensagem aviso={aviso} />
      <Button type="submit" loading={enviando}>Criar usuário</Button>
    </form>
  );
}

function MinhaSenha() {
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [repetida, setRepetida] = useState("");
  const { aviso, enviando, enviar } = useEnvio();
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      const ok = await enviar(async () => {
        if (nova !== repetida) throw new Error("Os PINs não são iguais.");
        await api.trocarMinhaSenha(atual, nova);
      }, "PIN alterado. Os outros aparelhos precisam entrar de novo.");
      if (ok) { setAtual(""); setNova(""); setRepetida(""); }
    }}>
      <div className="grid sm:grid-cols-3 gap-4">
        <Input label="PIN atual" type="password" required autoComplete="current-password" inputMode="numeric" value={atual} onChange={(e) => setAtual(e.target.value)} />
        <Input label="Novo PIN" type="password" required autoComplete="new-password" inputMode="numeric" maxLength={6} value={nova} onChange={(e) => setNova(e.target.value)} hint="6 números" />
        <Input label="Repita o novo PIN" type="password" required autoComplete="new-password" inputMode="numeric" maxLength={6} value={repetida} onChange={(e) => setRepetida(e.target.value)} />
      </div>
      <Mensagem aviso={aviso} />
      <Button type="submit" loading={enviando}>Trocar PIN</Button>
    </form>
  );
}

export default function UsuariosPage() {
  const { data: eu } = useEu();
  if (!eu) return null;
  return eu.master ? <Administrar eu={eu} /> : <Pagina titulo="Meu PIN" texto="Troque o PIN de acesso ao painel."><Secao titulo="Trocar o PIN"><MinhaSenha /></Secao></Pagina>;
}

function Pagina({ titulo, texto, children }: { titulo: string; texto: string; children: React.ReactNode }) {
  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-white">{titulo}</h1>
        <p className="text-sm text-slate-400">{texto}</p>
      </header>
      {children}
    </div>
  );
}

function Administrar({ eu }: { eu: { id: number } }) {
  const { data, error, mutate } = useSWR("usuarios", () => api.usuarios());
  return (
    <Pagina titulo="Usuários" texto="Só você, como administrador, cria e exclui usuários. Os outros usam o resto do painel e trocam o próprio PIN.">
      <Secao titulo="Quem tem acesso">
        {error ? <p role="alert" className="text-sm text-red-300">{error.message}</p>
          : !data ? <p className="text-sm text-slate-400">Carregando…</p>
          : <ul className="divide-y divide-slate-800 -my-3">{data.usuarios.map((u) => <Linha key={u.id} u={u} sou={u.id === eu.id} recarregar={() => mutate()} />)}</ul>}
      </Secao>
      <Secao titulo="Novo usuário"><Novo recarregar={() => mutate()} /></Secao>
      <Secao titulo="Meu PIN"><MinhaSenha /></Secao>
    </Pagina>
  );
}
