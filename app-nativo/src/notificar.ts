// Notificações do telefone. Cada gravidade tem o seu canal, para o Android tratar diferente:
//  Grave: alarme próprio, vibração longa, vermelho, tenta tocar até no "não perturbe" (se o usuário permitir);
//  Atenção: som e vibração padrão, laranja; Informação: discreta.
// Não dá para mudar som e importância de um canal que já existe: por isso os ids novos ("grave", "atencao", "info").
import * as Notifications from "expo-notifications";

import type { AvisoServidor } from "./tipos";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

type Gravidade = AvisoServidor["severity"];
const ESTILO: Record<Gravidade, { canal: string; rotulo: string; cor: string; prioridade: Notifications.AndroidNotificationPriority }> = {
  critical: { canal: "grave", rotulo: "🚨 GRAVE", cor: "#ef4444", prioridade: Notifications.AndroidNotificationPriority.MAX },
  warning: { canal: "atencao", rotulo: "⚠️ ATENÇÃO", cor: "#f59e0b", prioridade: Notifications.AndroidNotificationPriority.HIGH },
  info: { canal: "info", rotulo: "ℹ️ INFORMAÇÃO", cor: "#38bdf8", prioridade: Notifications.AndroidNotificationPriority.DEFAULT },
};

let pronto = false;
async function preparar(): Promise<boolean> {
  if (pronto) return true;
  const A = Notifications.AndroidImportance;
  await Notifications.setNotificationChannelAsync("grave", {
    name: "Avisos graves", description: "Falha, temperatura crítica e sobrecorrente", importance: A.MAX, sound: "alarme.wav",
    vibrationPattern: [0, 900, 300, 900, 300, 1400], enableVibrate: true, enableLights: true, lightColor: "#ef4444",
    bypassDnd: true, lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationChannelAsync("atencao", {
    name: "Avisos de atenção", description: "Temperatura alta, rede fora do normal, sem comunicação", importance: A.HIGH, sound: "default",
    vibrationPattern: [0, 400, 200, 400], enableLights: true, lightColor: "#f59e0b",
  });
  await Notifications.setNotificationChannelAsync("info", { name: "Informações", importance: A.DEFAULT, sound: null });
  await Notifications.deleteNotificationChannelAsync("avisos").catch(() => {}); // o canal da versão anterior
  let p = await Notifications.getPermissionsAsync();
  if (!p.granted) p = await Notifications.requestPermissionsAsync();
  pronto = p.granted;
  return pronto;
}

export async function pedirPermissao(): Promise<void> {
  try { await preparar(); } catch { /* sem aviso, o resto funciona */ }
}

/** Uma notificação por aviso, com a cara da gravidade. */
export async function notificarAviso(a: Pick<AvisoServidor, "severity" | "title" | "message">): Promise<void> {
  const e = ESTILO[a.severity] ?? ESTILO.info;
  try {
    if (!(await preparar())) return;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `${e.rotulo}: ${a.title}`, body: a.message, color: e.cor, priority: e.prioridade,
        sound: a.severity === "critical" ? "alarme.wav" : true, vibrate: a.severity === "critical" ? [0, 900, 300, 900, 300, 1400] : undefined,
      },
      trigger: { channelId: e.canal },
    });
  } catch { /* só o aviso */ }
}

/** Notificação simples (resumo). */
export async function notificar(titulo: string, texto: string): Promise<void> {
  try {
    if (await preparar()) await Notifications.scheduleNotificationAsync({ content: { title: titulo, body: texto }, trigger: { channelId: "atencao" } });
  } catch { /* só o aviso */ }
}
