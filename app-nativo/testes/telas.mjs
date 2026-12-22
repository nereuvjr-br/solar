// Apoio dos testes de tela: abre um componente de src/*.tsx com o React de mentira de apoio.mjs e devolve o texto que a pessoa veria.
//   const { Avisos } = await tela("Avisos");
//   const t = abrir(Avisos, { aoLer() {} });
//   assert.match(await t.ver(), /Tudo certo/);
//   await t.tocar("Marcar como lido"); // toca no botão e devolve o texto de depois
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

import { falso, json, respirar } from "./apoio.mjs";

const pecas = (...nomes) => nomes.map((n) => `export const ${n} = "${n}";`).join("\n");
const NADA = "() => ({ remove() {} })";
const TELA = {
  "react/jsx-runtime": `export const jsx = (t, p, k) => ({ t, p: p ?? {}, k }), jsxs = jsx, Fragment = "Fragment";`,
  "react-native": `
    ${pecas("View", "Text", "Pressable", "TextInput", "ScrollView", "Switch", "ActivityIndicator", "KeyboardAvoidingView", "RefreshControl", "Modal")}
    export const AppState = { addEventListener: (_, f) => { globalThis.falso.ouvintes.add(f); return { remove: () => globalThis.falso.ouvintes.delete(f) }; } };
    export const StyleSheet = { create: (x) => x, hairlineWidth: 1 }, Platform = { OS: "android" }, PixelRatio = { get: () => 3 }, StatusBar = { currentHeight: 24 };
    export const Alert = { alert() {} }, Linking = {}, PanResponder = { create: () => ({ panHandlers: {} }) };`,
  "react-native-svg": `${pecas("Circle", "G", "Line", "Path", "Rect")}\nconst T = "TextoDoGrafico"; export { T as Text }; export default "Svg";`,
  "expo-notifications": `
    export const AndroidImportance = {}, AndroidNotificationPriority = {}, AndroidNotificationVisibility = {}, setNotificationHandler = () => {};
    export const getPermissionsAsync = async () => ({ granted: true }), setNotificationChannelAsync = async () => {}, deleteNotificationChannelAsync = async () => {};
    export const scheduleNotificationAsync = async () => {}, dismissNotificationAsync = async () => {};`,
  "expo-task-manager": `export const defineTask = () => {}, isTaskRegisteredAsync = async () => true;`,
  "expo-background-task": `export const BackgroundTaskResult = {}, registerTaskAsync = async () => {}, unregisterTaskAsync = async () => {};`,
};
registerHooks({
  resolve(nome, contexto, proximo) {
    if (nome in TELA) return { url: `tela:${nome}`, shortCircuit: true };
    try { return proximo(nome, contexto); } catch (e) { // não há o .ts com este nome: é um .tsx
      if (nome.startsWith("./") && contexto.parentURL?.includes("/src/")) return { url: new URL(`${nome}.tsx`, contexto.parentURL).href, shortCircuit: true };
      throw e;
    }
  },
  load(url, contexto, proximo) {
    if (url.startsWith("tela:")) return { format: "module", source: TELA[url.slice(5)], shortCircuit: true };
    if (!url.endsWith(".tsx")) return proximo(url, contexto);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), { compilerOptions: { jsx: "react-jsx", module: "esnext", target: "es2023", verbatimModuleSyntax: true } });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { montar } = await import("react");
/** Importa src/<nome>.tsx já com as imitações */
export const tela = (nome) => import(`../src/${nome}.tsx`);

const LINHA = new Set(["View", "Text", "Pressable"]);
const letras = (n) => (Array.isArray(n) ? n.map(letras).join("") : n === null || n === undefined || typeof n === "boolean" ? ""
  : typeof n !== "object" ? String(n) : letras(n.p.children) + (LINHA.has(n.t) ? "\n" : ""));
const botoes = (n) => (Array.isArray(n) ? n.flatMap(botoes) : typeof n !== "object" || n === null ? [] : [...(n.t === "Pressable" ? [n] : []), ...botoes(n.p.children)]);

export function abrir(Componente, props = {}) {
  const montados = new Map(); // cada componente fica montado no seu lugar da árvore, com o próprio estado
  const pintar = (n, onde) => {
    if (Array.isArray(n)) return n.map((x, i) => pintar(x, `${onde}.${x?.k ?? i}`));
    if (n === null || typeof n !== "object") return n;
    if (typeof n.t !== "function") return { ...n, p: { ...n.p, children: pintar(n.p.children, `${onde}>${n.t}`) } };
    const lugar = `${onde}/${n.t.name}`, m = montados.get(lugar);
    if (m) m.trocar(() => n.t(n.p)); else montados.set(lugar, montar(() => n.t(n.p)));
    return pintar(montados.get(lugar).valor, lugar);
  };
  let arvore;
  const t = {
    /** Espera as buscas e devolve o texto, uma linha por pedaço */
    async ver() {
      for (let i = 0; i < 4; i++) { arvore = pintar({ t: Componente, p: props }, ""); await respirar(); }
      return letras(pintar({ t: Componente, p: props }, "")).replace(/\n+/g, "\n");
    },
    async tocar(texto) {
      await t.ver();
      const b = botoes(arvore).find((x) => letras(x).includes(texto));
      if (!b) throw new Error(`não há o botão "${texto}"`);
      b.p.onPress();
      return t.ver();
    },
    fechar() { for (const m of montados.values()) m.fechar(); },
  };
  return t;
}

/** Um servidor de mentira: rotas = { "/current": {...}, "/alertas": (url) => ({...}) }. O que não está nelas responde 404. */
export function servir(rotas) {
  falso.rede = async (url) => {
    const u = new URL(url), r = rotas[u.pathname.replace("/api/solar", "")];
    if (u.hostname === "casa.teste") throw new TypeError("Network request failed");
    return r ? json(typeof r === "function" ? r(u) : r) : json({ detail: "não existe" }, 404);
  };
}
