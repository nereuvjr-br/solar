"use client";
// src/components/BaixarApp.tsx — Link do aplicativo Android, quando o servidor tem o APK

import { useEffect, useState } from "react";
import useSWR from "swr";
import { Download, Smartphone } from "lucide-react";

const APK = "/aplicativo/deye-bridge.apk";

/** null: não oferecer (já está no aplicativo, é iPhone ou não há APK no servidor) */
function useApk(): { android: boolean } | null {
  const [aparelho, setAparelho] = useState<"android" | "computador" | null>(null);
  useEffect(() => {
    const instalado = matchMedia("(display-mode: standalone)").matches || document.referrer.startsWith("android-app://");
    const ua = navigator.userAgent;
    if (instalado || /iPhone|iPad/.test(ua)) return;
    setAparelho(/Android/.test(ua) ? "android" : "computador");
  }, []);
  const { data: existe } = useSWR(aparelho && "apk", () => fetch(APK, { method: "HEAD" }).then((r) => r.ok), { revalidateOnFocus: false });
  return aparelho && existe ? { android: aparelho === "android" } : null;
}

/** Cartão da tela inicial, só em celular Android */
export function CartaoApp() {
  if (!useApk()?.android) return null;
  return (
    <section className="bg-slate-900 border border-slate-800 rounded-xl p-4">
      <h2 className="text-sm font-semibold text-white flex items-center gap-2"><Smartphone size={16} /> Tenha o painel como aplicativo</h2>
      <p className="text-sm text-slate-400 mt-1">Depois de baixar, abra o arquivo. Se o Android pedir, permita instalar por este navegador.</p>
      <a href={APK} download className="mt-3 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-solar-500 hover:bg-solar-600 text-black text-sm font-semibold px-4 py-3">
        <Download size={16} /> Baixar aplicativo
      </a>
    </section>
  );
}

export function LinkApp({ className }: { className?: string }) {
  if (!useApk()) return null;
  return <a href={APK} download className={className}><Smartphone size={16} /> Aplicativo Android</a>;
}
