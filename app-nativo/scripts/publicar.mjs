// Confere o APK construído (npm run apk) e o coloca em ..\aplicativo\ (o que o servidor entrega em /aplicativo/):
// deye-bridge.apk e versao.json ({ versionCode, versionName, sha256 }). Os telefones veem a versão nova ao abrir e se atualizam.
// Para com erro se o endereço de dentro do APK, a versão ou a assinatura não forem os esperados.
// Uso: npm run publicar -- caminho/do/app.apk
import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const parar = (texto) => {
  console.error(texto);
  process.exit(2);
};
const informado = process.argv.slice(2).find((a) => !a.startsWith("--"));
if (!informado) parar("Uso: npm run publicar -- caminho/do/app.apk");
const apk = resolve(informado);
const ler = (nome) => JSON.parse(readFileSync(join(raiz, nome), "utf8"));
const app = ler("app.json").expo;
const prod = ler("producao.json");
const bytes = readFileSync(apk);
if (bytes.subarray(0, 2).toString() !== "PK") parar("O arquivo não parece um APK.");

const windows = process.platform === "win32";
const sdk = process.env.ANDROID_HOME ?? join(process.env.LOCALAPPDATA ?? "", "Android", "Sdk");
const ferramentas = join(sdk, "build-tools", readdirSync(join(sdk, "build-tools")).sort().at(-1));

const dentro = JSON.parse(windows
  ? execFileSync("C:\\Windows\\System32\\tar.exe", ["-xOf", apk, "assets/app.config"], { encoding: "utf8" })
  : execFileSync("unzip", ["-p", apk, "assets/app.config"], { encoding: "utf8" }));
if (dentro.extra?.servidor !== prod.servidor || dentro.extra?.local !== prod.local)
  parar(`O APK fala com ${dentro.extra?.servidor} / ${dentro.extra?.local}, e o esperado é ${prod.servidor} / ${prod.local}.`);

const pacote = execFileSync(join(ferramentas, windows ? "aapt2.exe" : "aapt2"), ["dump", "badging", apk], { encoding: "utf8", maxBuffer: 1 << 26 })
  .match(/package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/);
if (pacote?.[1] !== app.android.package || Number(pacote?.[2]) !== app.android.versionCode || pacote?.[3] !== app.version)
  parar(`O APK é ${pacote?.slice(1).join(" ")}, e o app.json diz ${app.android.package} ${app.android.versionCode} ${app.version}.`);

const certificados = [...execSync(`"${join(ferramentas, windows ? "apksigner.bat" : "apksigner")}" verify --print-certs "${apk}"`, { encoding: "utf8" })
  .matchAll(/certificate SHA-256 digest: ([0-9a-f]{64})/g)].map((m) => m[1]);
if (certificados.length === 0 || !certificados.every((c) => c === prod.certificado_sha256))
  parar("O APK não está assinado com a chave do Deye Bridge (producao.json, certificado_sha256).");

const sha = createHash("sha256").update(bytes).digest("hex");
const destino = join(raiz, "..", "aplicativo");
mkdirSync(destino, { recursive: true });
copyFileSync(apk, join(destino, "deye-bridge.apk"));
writeFileSync(join(destino, "versao.json"), JSON.stringify({ versionCode: app.android.versionCode, versionName: app.version, sha256: sha }) + "\n");
console.log(`Pronta a versão ${app.version} (${app.android.versionCode}), ${(bytes.length / 1e6).toFixed(1)} MB, sha256 ${sha.slice(0, 12)}… em ${destino}`);
