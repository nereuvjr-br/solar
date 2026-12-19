// src/components/ImportarFaturas.tsx — Envio dos PDFs da Energisa
"use client";

import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { api } from "@/lib/api";
import { mesCurto } from "@/lib/format";
import { Button } from "@/components/ui/Button";

export function ImportarFaturas({ aoTerminar }: { aoTerminar: () => void }) {
  const campo = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string }[]>([]);

  const enviar = async (arquivos: File[]) => {
    setOcupado(true);
    const linhas: { ok: boolean; texto: string }[] = [];
    for (const a of arquivos) {
      try {
        const f = await api.importarFatura(a);
        linhas.push({ ok: true, texto: `${f.cidade}, ${mesCurto(f.referencia)}: ${f.nova ? "importada" : "atualizada"}` });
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
    <div className="sm:text-right">
      <input
        ref={campo} type="file" accept="application/pdf" multiple hidden
        onChange={(e) => { const l = Array.from(e.target.files ?? []); if (l.length) enviar(l); }}
      />
      <Button onClick={() => campo.current?.click()} loading={ocupado} icon={<Upload size={14} />}>
        Importar contas em PDF
      </Button>
      {resultado.length > 0 && (
        <ul className="mt-2 text-xs space-y-0.5" aria-live="polite">
          {resultado.map((l, i) => (
            <li key={i} className={l.ok ? "text-slate-300" : "text-red-300"}>{l.texto}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
