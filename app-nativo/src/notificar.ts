// Aviso no telefone quando surge um problema grave, enquanto o aplicativo está aberto.
import * as Notifications from "expo-notifications";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

let pronto = false;
async function preparar(): Promise<boolean> {
  if (pronto) return true;
  await Notifications.setNotificationChannelAsync("avisos", { name: "Avisos da usina", importance: Notifications.AndroidImportance.HIGH });
  let p = await Notifications.getPermissionsAsync();
  if (!p.granted) p = await Notifications.requestPermissionsAsync();
  pronto = p.granted;
  return pronto;
}

export async function pedirPermissao(): Promise<void> {
  try { await preparar(); } catch { /* sem aviso, o resto funciona */ }
}

export async function notificar(titulo: string, texto: string): Promise<void> {
  try {
    if (await preparar()) await Notifications.scheduleNotificationAsync({ content: { title: titulo, body: texto }, trigger: { channelId: "avisos" } });
  } catch { /* só o aviso */ }
}
