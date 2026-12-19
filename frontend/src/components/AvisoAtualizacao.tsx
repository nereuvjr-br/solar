"use client";
// src/components/AvisoAtualizacao.tsx — Avisa, dentro do aplicativo Android, que há um APK mais novo

import { useEffect, useState } from "react";
import useSWR from "swr";
import { Download, X } from "lucide-react";

const CHAVE = "app_versao";
const DISPENSADO = "app_aviso_dispensado";

type Versao = { versionCode: number; versionName: string };

async function ultimaVersao(): Promise<Versao | null> {
  const r = await fetch("/aplicativo/versao.json", { cache: "no-store" });
  if (!r.ok) return null;
  const v = await r.json();
  return Number.isInteger(v?.versionCode) ? v : null;
}

/** O aplicativo abre o painel com ?app=<versão>. Chamada logo ao abrir, antes de qualquer redirecionamento, para lembrar qual está instalado. */
export function guardarVersaoDoApp() {
  const informada = new URLSearchParams(location.search).get("app");
  if (informada && /^\d{1,6}$/.test(informada)) localStorage.setItem(CHAVE, informada);
}

function versaoInstalada(): number | null {
  const emApp = matchMedia("(display-mode: standalone)").matches || document.referrer.startsWith("android-app://");
  const v = Number(localStorage.getItem(CHAVE));
  return emApp && v > 0 ? v : null;
}

export function AvisoAtualizacao() {
  const [instalada, setInstalada] = useState<number | null>(null);
  const [dispensado, setDispensado] = useState(true);
  useEffect(() => {
    setInstalada(versaoInstalada());
    setDispensado(sessionStorage.getItem(DISPENSADO) === "1");
  }, []);
  const { data: nova } = useSWR(instalada ? "app-versao" : null, ultimaVersao, { refreshInterval: 6 * 3600_000 });

  if (!instalada || !nova || nova.versionCode <= instalada || dispensado) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-amber-950 border-b border-amber-800 px-4 py-3 text-sm text-amber-100">
      <p className="flex-1 basis-56">
        Há uma versão nova do aplicativo{nova.versionName ? ` (${nova.versionName})` : ""}. Baixe, abra o arquivo e toque em atualizar.
      </p>
      <a href="/aplicativo/deye-bridge.apk" download className="inline-flex items-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-semibold px-3 py-2">
        <Download size={16} /> Baixar atualização
      </a>
      <button type="button" aria-label="Dispensar aviso" onClick={() => { sessionStorage.setItem(DISPENSADO, "1"); setDispensado(true); }} className="p-1 text-amber-200 hover:text-white">
        <X size={16} />
      </button>
    </div>
  );
}
