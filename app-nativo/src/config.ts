import Constants from "expo-constants";

const extra = (Constants.expoConfig?.extra ?? {}) as { servidor?: string; local?: string };
/** o endereço pela internet (Cloudflare, https) */
export const SERVIDOR = (extra.servidor ?? "").replace(/\/$/, "");
/** o endereço na rede de casa (http): mais rápido, e só responde dentro do Wi-Fi do servidor */
export const LOCAL = (extra.local ?? "").replace(/\/$/, "");
/** horário em que o sol costuma estar firme (hora do telefone); fora dele a falta de leitura é normal */
export const SOL_DAS = 6;
export const SOL_ATE = 17.5;
