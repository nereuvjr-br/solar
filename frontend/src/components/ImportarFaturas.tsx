// src/components/ImportarFaturas.tsx — Envio dos PDFs da Energisa
"use client";

import { useRef, useState } from "react";
import useSWR from "swr";
import { Upload } from "lucide-react";
import { api } from "@/lib/api";
import { mesCurto, num, reais } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { FaturaLida } from "@/types/telemetry";

interface Linha { ok: boolean; texto: string; avisos?: string[] }

/** O envio para e espera a pessoa responder; null = pular este arquivo */
interface Pergunta { tipo: "senha" | "casa"; texto: string; responder: (r: string | null) => void }

class ErroEnvio extends Error {
  constructor(mensagem: string, readonly status: number) { super(mensagem); }
}

/** Manda o PDF ao servidor. Com salvar = false ele só lê e devolve os números. */
async function mandar(arquivo: File, senha: string, salvar: boolean): Promise<FaturaLida> {
  const body = new FormData();
  body.append("arquivo", arquivo);
  if (senha) body.append("senha", senha);
  if (!salvar) body.append("salvar", "false");
  const res = await fetch("/api/solar/faturas", { method: "POST", body });
  const corpo = await res.json().catch(() => null);
  if (res.ok) return corpo as FaturaLida;
  if (res.status === 401) window.location.replace("/login");
  throw new ErroEnvio(typeof corpo?.detail === "string" ? corpo.detail : `Erro ${res.status} ao falar com o servidor.`, res.status);
}

export function ImportarFaturas({ aoTerminar }: { aoTerminar: () => void }) {
  const campo = useRef<HTMLInputElement>(null);
  const { data: contas } = useSWR("faturas", api.faturas);
  const [ocupado, setOcupado] = useState(false);
  const [pergunta, setPergunta] = useState<Pergunta | null>(null);
  const [resultado, setResultado] = useState<Linha[]>([]);

  const perguntar = (tipo: Pergunta["tipo"], texto: string) =>
    new Promise<string | null>((resolver) =>
      setPergunta({ tipo, texto, responder: (r) => { setPergunta(null); resolver(r); } }));

  const enviar = async (arquivos: File[]) => {
    setOcupado(true);
    setResultado([]);
    const linhas: Linha[] = [];
    // No primeiro uso todas as casas são novas, então não há o que perguntar
    const semCasas = contas?.unidades.length === 0;
    let senha = "";   // vale só para este envio: contas da mesma pessoa costumam ter a mesma senha

    const ler = async (a: File): Promise<FaturaLida> => {
      for (;;) {
        try {
          return await mandar(a, senha, semCasas);
        } catch (e) {
          if (!(e instanceof ErroEnvio) || e.status !== 423) throw e;
          const digitada = await perguntar("senha", `${a.name}: ${e.message}`);
          if (!digitada) throw new Error("Não importada, porque o arquivo pede senha.");
          senha = digitada;
        }
      }
    };

    for (const a of arquivos) {
      try {
        let f = await ler(a);
        if (!f.salva) {
          if (f.unidade_nova && !(await perguntar("casa",
            `${a.name}: esta conta é de uma casa que ainda não está no painel (${f.cidade}, unidade ${f.uc}). Adicionar?`))) {
            throw new Error("Não importada, porque é de outra casa.");
          }
          f = await mandar(a, senha, true);
        }
        linhas.push({
          ok: true, avisos: f.avisos,
          texto: `${f.cidade}, ${mesCurto(f.referencia)}: ${f.nova ? "importada" : "atualizada"}. Valor de ${reais(f.valor_total)}, consumo de ${num(f.consumo_kwh)} kWh.`,
        });
      } catch (e) {
        linhas.push({ ok: false, texto: `${a.name}: ${e instanceof Error ? e.message : "falhou"}` });
      }
      setResultado([...linhas]);
    }
    setOcupado(false);
    if (campo.current) campo.current.value = "";
    aoTerminar();
  };

  return (
    <div className="sm:text-right sm:max-w-md">
      <input
        ref={campo} type="file" accept="application/pdf" multiple hidden
        onChange={(e) => { const l = Array.from(e.target.files ?? []); if (l.length) enviar(l); }}
      />
      <Button onClick={() => campo.current?.click()} loading={ocupado} icon={<Upload size={14} />}>
        Importar contas em PDF
      </Button>
      {pergunta && (
        <form key={pergunta.texto} className="mt-3 space-y-3 text-left bg-slate-900 border border-slate-800 rounded-xl p-4" onSubmit={(e) => {
          e.preventDefault();
          pergunta.responder(pergunta.tipo === "senha" ? String(new FormData(e.currentTarget).get("senha") ?? "") : "sim");
        }}>
          <p className="text-sm text-slate-300 break-words" role="alert">{pergunta.texto}</p>
          {pergunta.tipo === "senha" && (
            <Input label="Senha do arquivo" name="senha" type="password" autoComplete="off" required autoFocus hint="Usada só para abrir o PDF. Não fica guardada." />
          )}
          <div className="flex gap-2">
            <Button size="sm" type="submit">{pergunta.tipo === "senha" ? "Abrir" : "Adicionar casa"}</Button>
            <Button size="sm" type="button" variant="secondary" onClick={() => pergunta.responder(null)}>Pular esta conta</Button>
          </div>
        </form>
      )}
      {resultado.length > 0 && (
        <ul className="mt-2 text-xs space-y-1" aria-live="polite">
          {resultado.map((l, i) => (
            <li key={i} className={`break-words ${l.ok ? "text-slate-300" : "text-red-300"}`}>
              {l.texto}
              {l.avisos?.map((a) => <span key={a} className="block text-amber-300">{a}</span>)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
