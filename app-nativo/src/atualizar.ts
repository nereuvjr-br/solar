// A atualização sozinha (APK direto, sem loja): ao abrir, pergunta a versão publicada; se é maior, baixa o APK do próprio
// servidor, confere o sha256 e abre o instalador do Android (a pessoa toca em "Atualizar").
import * as Application from "expo-application";
import * as Crypto from "expo-crypto";
import { File } from "expo-file-system";
import { cacheDirectory, downloadAsync, getContentUriAsync } from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";

import { baseUrl } from "./api";

export interface VersaoPublicada { versionCode: number; versionName: string; sha256?: string }

export async function versaoNova(): Promise<VersaoPublicada | null> {
  try {
    const r = await fetch(`${baseUrl()}/aplicativo/versao.json`, { headers: { accept: "application/json" } });
    if (!r.ok) return null;
    const v = (await r.json()) as VersaoPublicada;
    const instalada = Number(Application.nativeBuildVersion ?? "0");
    return v.versionCode > instalada && v.sha256 ? v : null;
  } catch {
    return null;
  }
}

export async function atualizar(v: VersaoPublicada): Promise<void> {
  const destino = `${cacheDirectory}deye-bridge-${v.versionName}.apk`;
  const baixado = await downloadAsync(`${baseUrl()}/aplicativo/deye-bridge.apk`, destino);
  if (baixado.status !== 200) throw new Error("não baixou");
  const bytes = await new File(destino).arrayBuffer();
  const hash = [...new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes))]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hash !== (v.sha256 ?? "").toLowerCase()) throw new Error("o arquivo baixado não confere");
  const uri = await getContentUriAsync(destino);
  await IntentLauncher.startActivityAsync("android.intent.action.INSTALL_PACKAGE", { data: uri, flags: 1 });
}
