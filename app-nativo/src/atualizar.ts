// A atualização do aplicativo (APK direto, sem loja): pergunta ao servidor a versão publicada; se é maior, baixa o APK do próprio
// servidor, confere o sha256 e abre o instalador do Android (a pessoa toca em "Atualizar"). Consulta ao abrir e, ao voltar para o
// aplicativo, no máximo a cada 6 horas.
import * as Application from "expo-application";
import { File, Paths } from "expo-file-system";
import { getContentUriAsync } from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { baseUrl, comTempo, escolherEndereco } from "./api";

export interface VersaoPublicada { versionCode: number; versionName: string; sha256: string }
/** "não verificou" é diferente de "em dia": o servidor não respondeu, ou respondeu algo que não dá para usar. */
export type Consulta = { estado: "nova"; versao: VersaoPublicada } | { estado: "em dia" } | { estado: "não verificou" };

const CADA_MS = 6 * 3_600_000;
const PARADO_MS = 60_000; // o download desiste se ficar este tempo sem receber nada
const APK = /^deye-bridge-.*\.apk$/;

export async function consultarVersao(): Promise<Consulta> {
  const perguntar = () => comTempo(`${baseUrl()}/aplicativo/versao.json`, 10_000, { headers: { accept: "application/json" } });
  try {
    const { r, corpo } = await perguntar().catch(async () => { await escolherEndereco(); return perguntar(); });
    const v = corpo as VersaoPublicada | null;
    if (!r.ok || !Number.isInteger(v?.versionCode)) return { estado: "não verificou" };
    if (v!.versionCode <= Number(Application.nativeBuildVersion ?? "0")) return { estado: "em dia" };
    return /^[0-9a-f]{64}$/i.test(v!.sha256 ?? "") ? { estado: "nova", versao: v! } : { estado: "não verificou" }; // sem o sha256 não dá para conferir o arquivo
  } catch {
    return { estado: "não verificou" };
  }
}

const confere = async (f: File, v: VersaoPublicada) => f.exists && (await f.digest("SHA-256")).toLowerCase() === v.sha256.toLowerCase();
const apagar = (f: File) => { try { f.delete(); } catch { /* o Android já apagou */ } };

async function baixar(destino: File, aoAndar?: (pct: number | null) => void): Promise<void> {
  const c = new AbortController();
  let t = setTimeout(() => c.abort(), PARADO_MS);
  try {
    await File.downloadFileAsync(`${baseUrl()}/aplicativo/deye-bridge.apk`, destino, {
      idempotent: true, signal: c.signal,
      onProgress: ({ bytesWritten, totalBytes }) => {
        clearTimeout(t);
        t = setTimeout(() => c.abort(), PARADO_MS);
        aoAndar?.(totalBytes > 0 ? Math.floor((bytesWritten / totalBytes) * 100) : null);
      },
    });
  } finally {
    clearTimeout(t);
  }
}

/** Baixa (ou reaproveita o que já baixou), confere e abre o instalador. O que falhar vira um Error com a frase para a tela. */
export async function atualizar(v: VersaoPublicada, aoAndar?: (pct: number | null) => void): Promise<void> {
  const destino = new File(Paths.cache, `deye-bridge-${v.versionName.replace(/[^\w.-]/g, "")}.apk`);
  try { // os APKs das versões anteriores só ocupam espaço (40 MB cada)
    for (const f of Paths.cache.list()) if (f instanceof File && APK.test(f.name) && f.name !== destino.name) apagar(f);
  } catch { /* não atrapalha a atualização */ }
  if (!(await confere(destino, v).catch(() => false))) {
    try {
      await baixar(destino, aoAndar);
    } catch {
      apagar(destino);
      throw new Error("Não deu para baixar a atualização. Confira a internet e o espaço livre do telefone e tente de novo.");
    }
    if (!(await confere(destino, v).catch(() => false))) {
      apagar(destino);
      throw new Error("O arquivo baixado veio com defeito e foi descartado. Tente de novo.");
    }
  }
  try {
    await IntentLauncher.startActivityAsync("android.intent.action.INSTALL_PACKAGE", { data: await getContentUriAsync(destino.uri), flags: 1 });
  } catch {
    throw new Error("O Android não abriu o instalador. Tente de novo.");
  }
}

export type Atualizacao = ReturnType<typeof useAtualizacao>;
/** O estado da atualização, um só para a faixa do alto e para a tela Conta. `ligado` = já pode falar com o servidor. */
export function useAtualizacao(ligado: boolean) {
  const [consulta, setConsulta] = useState<Consulta | null>(null);
  const [procurando, setProcurando] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const consultadoEm = useRef(0);

  const procurar = useCallback(async (): Promise<Consulta> => {
    setProcurando(true);
    const c = await consultarVersao();
    if (c.estado !== "não verificou") consultadoEm.current = Date.now(); // se não verificou, tenta de novo na próxima vez que abrir
    setConsulta((antes) => (c.estado === "não verificou" && antes?.estado === "nova" ? antes : c));
    setProcurando(false);
    return c;
  }, []);

  const instalar = useCallback(async (v: VersaoPublicada) => {
    setBaixando(true);
    setPct(null);
    setErro(null);
    try {
      await atualizar(v, setPct);
      setErro("A versão nova ainda não foi instalada. Toque para tentar de novo."); // instalada, o Android fecha o aplicativo antes daqui
    } catch (e) {
      setErro((e as Error).message);
    }
    setBaixando(false);
  }, []);

  useEffect(() => {
    if (!ligado) return;
    const ver = () => { if (Date.now() - consultadoEm.current > CADA_MS) void procurar(); };
    ver();
    const sub = AppState.addEventListener("change", (e) => { if (e === "active") ver(); });
    return () => sub.remove();
  }, [ligado, procurar]);

  return { consulta, nova: consulta?.estado === "nova" ? consulta.versao : null, procurando, baixando, pct, erro, procurar, instalar };
}
