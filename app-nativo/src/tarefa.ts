// Os avisos no celular, com o aplicativo aberto ou fechado.
// O servidor é quem enxerga a usina 24 horas e grava os avisos (/alertas). Aqui o telefone só pergunta "tem aviso novo?" e,
// se tiver, mostra uma notificação. Com o aplicativo aberto a pergunta é de minuto em minuto; fechado, o Android a faz sozinho
// numa tarefa em segundo plano (WorkManager), no mínimo a cada 15 minutos: não é instantâneo, e o Android pode adiar mais
// quando a bateria está fraca ou o aplicativo está restrito.
import * as BackgroundTask from "expo-background-task";
import * as SecureStore from "expo-secure-store";
import * as TaskManager from "expo-task-manager";

import { api, cookieSalvo, escolherEndereco } from "./api";
import { notificar, notificarAviso } from "./notificar";
import { SOL_ATE, SOL_DAS } from "./config";
import type { AvisoServidor } from "./tipos";

const NOME = "avisos-em-segundo-plano";
const ULTIMO = "ultimo-aviso-visto";

/** Pergunta ao servidor pelos avisos novos (id maior que o último visto) e notifica. Devolve quantos notificou. */
export async function verificarAvisos(): Promise<number> {
  if (!(await cookieSalvo())) return 0; // ainda não entrou
  const r = await api.naoLidosAtivos();
  const ids = r.alertas.map((a) => a.id);
  const visto = await SecureStore.getItemAsync(ULTIMO);
  const maior = Math.max(0, ...ids, Number(visto ?? 0));
  if (visto === null) { // primeira vez: não avisa do que já existia
    await SecureStore.setItemAsync(ULTIMO, String(maior));
    return 0;
  }
  // À noite o inversor dorme e "sem comunicação" é normal: não vira notificação (continua na lista de Avisos).
  const hora = new Date().getHours() + new Date().getMinutes() / 60;
  const noite = hora < SOL_DAS || hora >= SOL_ATE;
  const novos: AvisoServidor[] = r.alertas
    .filter((a) => a.id > Number(visto) && !(noite && a.alert_id === "offline"))
    .sort((a, b) => a.id - b.id);
  if (maior > Number(visto)) await SecureStore.setItemAsync(ULTIMO, String(maior));
  // Uma notificação para cada aviso, do mais leve ao mais grave: o grave fica por último, no alto da lista do telefone.
  // Passando de 8 de uma vez, os mais graves saem um a um e o resto vira um resumo.
  const peso = { info: 0, warning: 1, critical: 2 } as const;
  const ordem = [...novos].sort((x, y) => peso[y.severity] - peso[x.severity] || x.id - y.id);
  const sozinhos = ordem.slice(0, 8).reverse();
  const resto = ordem.slice(8);
  if (resto.length) await notificar(`+${resto.length} avisos da usina`, resto.map((a) => a.title).join("; "));
  for (const a of sozinhos) await notificarAviso(a);
  return novos.length;
}

TaskManager.defineTask(NOME, async () => {
  try {
    await escolherEndereco();
    await verificarAvisos();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Liga a checagem com o aplicativo fechado (a cada 15 minutos, o mínimo do Android). */
export async function ligarTarefa(): Promise<void> {
  try {
    if (!(await TaskManager.isTaskRegisteredAsync(NOME))) await BackgroundTask.registerTaskAsync(NOME, { minimumInterval: 15 });
  } catch { /* sem a tarefa, os avisos só chegam com o aplicativo aberto */ }
}

/** Ao sair da conta: para a tarefa e esquece o último aviso. */
export async function desligarTarefa(): Promise<void> {
  try { if (await TaskManager.isTaskRegisteredAsync(NOME)) await BackgroundTask.unregisterTaskAsync(NOME); } catch { /* ok */ }
  await SecureStore.deleteItemAsync(ULTIMO);
}
