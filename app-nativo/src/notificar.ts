// Notificações do telefone. Cada gravidade tem o seu canal, para o Android tratar diferente:
//  Grave: alarme próprio, vibração longa, vermelho, tenta tocar até no "não perturbe" (se o usuário permitir);
//  Atenção: som e vibração padrão, laranja; Informação: discreta.
// Não dá para mudar som e importância de um canal que já existe: por isso os ids novos ("grave", "atencao", "info").
// O que dizer e quando tocar é decidido em regrasAvisos.ts.
import * as Notifications from "expo-notifications";

import type { Notificacao } from "./regrasAvisos";
import type { Gravidade } from "./textosAvisos";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

const VIBRA_GRAVE = [0, 900, 300, 900, 300, 1400];
export const CANAL: Record<Gravidade, string> = { critical: "grave", warning: "atencao", info: "info" };
const ESTILO: Record<Gravidade, { cor: string; prioridade: Notifications.AndroidNotificationPriority }> = {
  critical: { cor: "#ef4444", prioridade: Notifications.AndroidNotificationPriority.MAX },
  warning: { cor: "#f59e0b", prioridade: Notifications.AndroidNotificationPriority.HIGH },
  info: { cor: "#38bdf8", prioridade: Notifications.AndroidNotificationPriority.DEFAULT },
};

let canaisProntos = false;
async function prepararCanais(): Promise<void> {
  if (canaisProntos) return;
  const A = Notifications.AndroidImportance;
  await Notifications.setNotificationChannelAsync("grave", {
    name: "Avisos graves", description: "Usina parada, defeito, calor demais e falta de comunicação", importance: A.MAX, sound: "alarme.wav",
    vibrationPattern: VIBRA_GRAVE, enableVibrate: true, enableLights: true, lightColor: "#ef4444",
    bypassDnd: true, lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationChannelAsync("atencao", {
    name: "Avisos de atenção", description: "Temperatura alta, rede fora do normal, servidor sem resposta", importance: A.HIGH, sound: "default",
    vibrationPattern: [0, 400, 200, 400], enableLights: true, lightColor: "#f59e0b",
  });
  await Notifications.setNotificationChannelAsync("info", { name: "Informações", importance: A.DEFAULT, sound: null });
  await Notifications.deleteNotificationChannelAsync("avisos").catch(() => {}); // o canal da versão anterior
  canaisProntos = true;
}

/** O Android deixa este aplicativo notificar? Pergunta sempre: a pessoa pode bloquear a qualquer hora. */
export async function podeNotificar(): Promise<boolean> {
  try {
    const p = await Notifications.getPermissionsAsync();
    return p.granted && p.status !== "denied";
  } catch {
    return false;
  }
}

/** Pede a permissão, se faltar. Só com o aplicativo aberto: em segundo plano não há tela para a pergunta. */
export async function pedirPermissao(): Promise<void> {
  try {
    await prepararCanais();
    if (!(await podeNotificar())) await Notifications.requestPermissionsAsync();
  } catch { /* sem aviso, o resto funciona */ }
}

/** Mostra (ou troca, se a chave já está na lista do telefone). Devolve true só se o Android aceitou mostrar. */
export async function mostrar(n: Notificacao): Promise<boolean> {
  const e = ESTILO[n.severity], grave = n.severity === "critical" && !n.quieto;
  try {
    if (!(await podeNotificar())) return false;
    await prepararCanais();
    await Notifications.scheduleNotificationAsync({
      identifier: n.chave,
      content: {
        title: n.titulo, body: n.texto, data: n.data, color: e.cor, priority: e.prioridade,
        // sem som e sem "vibrate", o Android mostra calado, seja qual for o canal
        sound: n.quieto ? false : grave ? "alarme.wav" : true, vibrate: grave ? VIBRA_GRAVE : undefined,
      },
      trigger: { channelId: CANAL[n.severity] },
    });
    return true;
  } catch {
    return false;
  }
}

/** Tira da lista do telefone (se ainda estiver lá). */
export async function tirar(chave: string): Promise<boolean> {
  try {
    await Notifications.dismissNotificationAsync(chave);
    return true;
  } catch {
    return false;
  }
}

/** As gravidades que a pessoa desligou nos ajustes do Android. */
export async function canaisDesligados(): Promise<Gravidade[]> {
  const desligados: Gravidade[] = [];
  for (const g of Object.keys(CANAL) as Gravidade[]) {
    const c = await Notifications.getNotificationChannelAsync(CANAL[g]).catch(() => null);
    if (c?.importance === Notifications.AndroidImportance.NONE) desligados.push(g);
  }
  return desligados;
}
