// Apoio dos testes: deixa o Node importar os arquivos de src/ que usam módulos do Expo e do React Native, trocando esses módulos
// por imitações em memória. Uso, no alto do teste:
//   import { falso, limpar, json, src } from "./apoio.mjs";
//   const { api } = await src("api");
// falso.rede responde ao fetch; falso.cofre é o SecureStore; falso.arquivos são os arquivos do telefone (endereço → conteúdo).
import { registerHooks } from "node:module";

export const falso = (globalThis.falso = {});
/** Volta tudo ao estado de um telefone recém-instalado. */
export function limpar() {
  Object.assign(falso, {
    cofre: new Map(), arquivos: new Map(), pedidos: [], intents: [], ouvintes: new Set(), sockets: [],
    rede: async () => { throw new TypeError("Network request failed"); },
    extra: { servidor: "https://servidor.teste", local: "http://casa.teste" }, versaoInstalada: "12",
  });
}
limpar();

/** Uma resposta da API em JSON */
export const json = (corpo, status = 200, headers = {}) => new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json", ...headers } });
/** Avisa o aplicativo que foi para o fundo ("background") ou voltou ("active") */
export const mudarEstado = (e) => { for (const f of [...falso.ouvintes]) f(e); };

globalThis.fetch = async (url, init = {}) => {
  falso.pedidos.push({ url: String(url), metodo: init.method ?? "GET", headers: init.headers ?? {}, corpo: init.body });
  return Promise.race([
    Promise.resolve(falso.rede(String(url), init)),
    new Promise((_, nao) => init.signal?.addEventListener("abort", () => nao(new Error("abortado")))),
  ]);
};
globalThis.WebSocket = class {
  constructor(url, _p, o) { Object.assign(this, { url, headers: o?.headers, fechado: false }); falso.sockets.push(this); }
  close() { this.fechado = true; }
};

const IMITACOES = {
  "expo-secure-store": `
    const c = () => globalThis.falso.cofre;
    export const getItemAsync = async (k) => c().get(k) ?? null;
    export const setItemAsync = async (k, v) => { c().set(k, v); };
    export const deleteItemAsync = async (k) => { c().delete(k); };`,
  "expo-constants": `export default { get expoConfig() { return { extra: globalThis.falso.extra }; } };`,
  "expo-application": `export const applicationId = "br.teste"; export let nativeBuildVersion = globalThis.falso.versaoInstalada; export const nativeApplicationVersion = "2.0.2";`,
  "expo-intent-launcher": `export const startActivityAsync = async (acao, p) => { globalThis.falso.intents.push({ acao, ...p }); return { resultCode: 0 }; };`,
  "expo-file-system/legacy": `export const getContentUriAsync = async (u) => u.replace("file://", "content://");`,
  "expo-file-system": `
    import { createHash } from "node:crypto";
    const a = () => globalThis.falso.arquivos;
    const junta = (p) => p.map((x) => (typeof x === "string" ? x : x.uri)).join("/");
    export class Directory {
      constructor(...p) { this.uri = junta(p); }
      get exists() { return this.uri === "file:///cache" || a().has(this.uri); }
      create() { a().set(this.uri, null); }
      list() { return [...a().keys()].filter((u) => u.startsWith(this.uri + "/") && !u.slice(this.uri.length + 1).includes("/")).map((u) => (a().get(u) === null ? new Directory(u) : new File(u))); }
      delete() { for (const u of [...a().keys()]) if (u === this.uri || u.startsWith(this.uri + "/")) a().delete(u); }
    }
    export class File {
      constructor(...p) { this.uri = junta(p); }
      get name() { return this.uri.split("/").at(-1); }
      get exists() { return a().has(this.uri); }
      get size() { return a().get(this.uri)?.length ?? 0; }
      get lastModified() { return globalThis.falso.idade?.(this.name) ?? Date.now(); }
      textSync() { return a().get(this.uri); }
      writeSync(t) { a().set(this.uri, t); }
      async bytes() { if (!this.exists) throw new Error("não abre"); return new TextEncoder().encode(a().get(this.uri)); }
      async digest() { return createHash("sha256").update(a().get(this.uri)).digest("hex"); }
      delete() { if (!a().delete(this.uri)) throw new Error("não existe"); }
      static async downloadFileAsync(url, destino, o) { const t = await globalThis.falso.baixar(url, o); a().set(destino.uri, t); return destino; }
    }
    export const Paths = { cache: new Directory("file:///cache") };`,
  "react-native": `export const AppState = { addEventListener: (_, f) => { globalThis.falso.ouvintes.add(f); return { remove: () => globalThis.falso.ouvintes.delete(f) }; } };`,
  // Um React mínimo, só com o que src/ usa, para testar os ganchos sem tela. montar(f) executa f como um componente; as telas inteiras
  // são montadas por telas.mjs.
  react: `
    let c = null;
    const mudou = (a, b) => !a || !b || a.length !== b.length || a.some((x, i) => !Object.is(x, b[i]));
    const vaga = (criar) => { const i = c.i++; return (c.vagas[i] ??= criar()); };
    export function montar(gancho) {
      const eu = { vagas: [], i: 0, vivo: true, efeitos: [], pinturas: 0, valor: undefined, gancho };
      eu.pintar = () => {
        if (!eu.vivo) return;
        eu.agendado = false; eu.pinturas++;
        c = eu; eu.i = 0; eu.efeitos = [];
        try { eu.valor = eu.gancho(); } finally { c = null; }
        for (const e of eu.efeitos) { e.fim?.(); e.fim = e.f(); }
      };
      eu.trocar = (g) => { eu.gancho = g; eu.pintar(); };
      eu.fechar = () => { eu.vivo = false; for (const v of eu.vagas) v?.fim?.(); };
      eu.pintar();
      return eu;
    }
    const agendar = (eu) => { if (!eu.agendado) { eu.agendado = true; queueMicrotask(eu.pintar); } };
    export function useState(inicial) {
      const eu = c;
      const v = vaga(() => { const s = { v: typeof inicial === "function" ? inicial() : inicial }; s.set = (n) => { const novo = typeof n === "function" ? n(s.v) : n; if (!Object.is(novo, s.v)) { s.v = novo; agendar(eu); } }; return s; });
      return [v.v, v.set];
    }
    export const useRef = (v) => vaga(() => ({ current: v }));
    export const useMemo = (f, d) => { const v = vaga(() => ({})); if (mudou(v.d, d)) { v.v = f(); v.d = d; } return v.v; };
    export const useCallback = (f, d) => useMemo(() => f, d);
    export const useEffect = (f, d) => { const v = vaga(() => ({})); if (!d || mudou(v.d, d)) { v.d = d; v.f = f; c.efeitos.push(v); } };
    export const useSyncExternalStore = (assinar, ler) => { const [, s] = useState(0); useEffect(() => assinar(() => s((n) => n + 1)), []); return ler(); };
    export const memo = (f) => f;
    export const createContext = (v) => ({ v });
    export const useContext = (x) => x.v;`,
};

registerHooks({
  resolve(nome, contexto, proximo) {
    if (nome in IMITACOES) return { url: `imitacao:${nome}`, shortCircuit: true };
    if (nome.startsWith("./") && !/\.\w+$/.test(nome) && contexto.parentURL?.includes("/src/")) return proximo(`${nome}.ts`, contexto);
    return proximo(nome, contexto);
  },
  load(url, contexto, proximo) {
    if (url.startsWith("imitacao:")) return { format: "module", source: IMITACOES[url.slice(9)], shortCircuit: true };
    return proximo(url, /\/src\/[^/]+\.ts$/.test(url) ? { ...contexto, format: "module-typescript" } : contexto);
  },
});

/** Importa src/<nome>.ts já com as imitações */
export const src = (nome) => import(`../src/${nome}.ts`);
/** Deixa terminar o que está pendente (promessas), sem esperar tempo de verdade */
export const respirar = async (vezes = 30) => { for (let i = 0; i < vezes; i++) await new Promise((r) => setImmediate(r)); };
