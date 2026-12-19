"use client";
// src/app/login/page.tsx — Entrada no painel e criação do primeiro usuário

import { useState } from "react";
import useSWR from "swr";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Sun } from "lucide-react";

export default function LoginPage() {
  const { data, error: semServidor } = useSWR("acesso", () => api.acesso());
  const [codigo, setCodigo] = useState("");
  const [login, setLogin] = useState("");
  const [senha, setSenha] = useState("");
  const [repetida, setRepetida] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const primeiro = data?.primeiro_acesso;

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    if (primeiro && senha !== repetida) return setErro("Os PINs não são iguais.");
    setEnviando(true);
    try {
      await (primeiro ? api.primeiroUsuario(codigo, senha) : api.login(login, senha));
      window.location.replace("/");
    } catch (e) {
      setErro((e as Error).message);
      setEnviando(false);
    }
  }

  return (
    <div className="min-h-screen grid place-items-center p-6">
      <div className="w-full max-w-sm rounded-xl border border-slate-800 bg-slate-900 p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-lg bg-solar-500 grid place-items-center"><Sun size={20} className="text-black" /></div>
          <div>
            <h1 className="text-lg font-bold text-white">Deye Bridge</h1>
            <p className="text-sm text-slate-400">{primeiro ? "Crie o primeiro usuário" : "Entre para ver o painel"}</p>
          </div>
        </div>

        {semServidor ? <p role="alert" className="text-sm text-red-300">O servidor não respondeu. Recarregue a página em instantes.</p>
          : !data ? <p className="text-sm text-slate-400">Carregando…</p> : (
          <form onSubmit={enviar} className="space-y-4">
            {primeiro && (
              <Input label="Código de instalação" value={codigo} onChange={(e) => setCodigo(e.target.value)} required autoFocus
                autoComplete="off" hint="Aparece no registro do contêiner deye_api, no servidor" />
            )}
            {primeiro ? (
              <Input label="Usuário" value={data?.master ?? ""} readOnly hint="O primeiro usuário é o administrador" />
            ) : <Input label="Usuário" value={login} onChange={(e) => setLogin(e.target.value)} required autoFocus={!primeiro}
              autoComplete="username" autoCapitalize="none" spellCheck={false} />}
            <Input label="PIN" type="password" inputMode="numeric" value={senha} onChange={(e) => setSenha(e.target.value)} required
              autoComplete={primeiro ? "new-password" : "current-password"} hint={primeiro ? "6 números" : undefined} />
            {primeiro && (
              <Input label="Repita o PIN" type="password" inputMode="numeric" maxLength={6} value={repetida} onChange={(e) => setRepetida(e.target.value)} required autoComplete="new-password" />
            )}
            {erro && <p role="alert" className="text-sm text-red-300">{erro}</p>}
            <Button type="submit" loading={enviando} className="w-full justify-center h-11">{primeiro ? "Criar e entrar" : "Entrar"}</Button>
          </form>
        )}
      </div>
    </div>
  );
}
