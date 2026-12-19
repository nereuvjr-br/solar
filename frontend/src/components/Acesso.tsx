"use client";
// src/components/Acesso.tsx — Só mostra o painel depois de confirmar a sessão

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import useSWR from "swr";
import { api } from "@/lib/api";
import { AvisoAtualizacao, guardarVersaoDoApp } from "@/components/AvisoAtualizacao";
import { Sidebar } from "@/components/Sidebar";

export const useEu = () => useSWR("eu", () => api.eu());

function Painel({ children }: { children: React.ReactNode }) {
  const { data: eu, error, mutate } = useEu();
  if (!eu) {
    return (
      <div className="flex-1 grid place-items-center p-6 text-sm text-slate-400">
        {error ? (
          <div className="text-center space-y-3">
            <p>Não foi possível abrir o painel. {error.message}</p>
            <button type="button" onClick={() => mutate()} className="underline text-slate-200">Tentar de novo</button>
          </div>
        ) : "Carregando…"}
      </div>
    );
  }
  return (
    <>
      <Sidebar />
      <main className="flex-1 min-w-0 peer-[.menu]:pt-14 md:peer-[.menu]:pt-0 md:peer-[.menu]:pl-64">
        <AvisoAtualizacao />
        {children}
      </main>
    </>
  );
}

export function Acesso({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  useEffect(() => {
    guardarVersaoDoApp();
    // Só existe em https ou localhost
    navigator.serviceWorker?.register("/sw.js").catch(() => {});
  }, []);
  if (pathname === "/login") return <main className="flex-1 min-w-0">{children}</main>;
  return <Painel>{children}</Painel>;
}
