// Constrói o APK nesta máquina (Android SDK e Java 17). Sempre assinado com a chave do Deye Bridge (plugins/assinatura.js).
// O Windows não aceita caminhos com mais de 260 caracteres e o build nativo (CMake/Ninja) passa disso nesta pasta: por isso o
// projeto é copiado para uma pasta curta (SOLAR_CONSTRUIR_EM, padrão C:\s), construído lá e o APK volta para
// android/app/build/outputs/apk/release/app-release.apk.
// Uso: npm run apk                 (celulares: arm64 e arm 32 bits)
//      npm run apk -- --emulador   (inclui x86_64, para o emulador do Windows; NÃO publique este)
import { execSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const emulador = process.argv.includes("--emulador");
const windows = process.platform === "win32";
const curta = resolve(process.env.SOLAR_CONSTRUIR_EM ?? (windows ? "C:\\s" : join(raiz, "android-build")));
const sdk = process.env.ANDROID_HOME ?? join(process.env.LOCALAPPDATA ?? "", "Android", "Sdk");
if (!existsSync(sdk)) {
  console.error("Não achei o Android SDK: defina ANDROID_HOME.");
  process.exit(2);
}
const assinatura = resolve(process.env.SOLAR_ASSINATURA ?? join(raiz, "..", "..", "solar-chave-android", "chave.properties"));
if (!existsSync(assinatura)) {
  console.error(`Não achei a chave de assinatura (${assinatura}). Defina SOLAR_ASSINATURA (README.md).`);
  process.exit(2);
}
const env = { ...process.env, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk, SOLAR_EMULADOR: emulador ? "1" : "", SOLAR_ASSINATURA: assinatura };
const rodar = (comando, cwd) => execSync(comando, { cwd, env, stdio: "inherit" });

// copia o projeto (sem node_modules, android e .expo) e instala as dependências lá, uma vez por package-lock
mkdirSync(curta, { recursive: true });
if (windows) {
  // robocopy devolve 0 a 7 quando deu certo
  const r = spawnSync("robocopy", [raiz, curta, "/E", "/XD", "node_modules", "android", ".expo", "/NFL", "/NDL", "/NJH", "/NJS", "/NP"], { stdio: "inherit" });
  if (r.status === null || r.status >= 8) { console.error("Não consegui copiar o projeto para a pasta curta."); process.exit(2); }
} else {
  rodar(`rsync -a --exclude node_modules --exclude android --exclude .expo "${raiz}/" "${curta}/"`, raiz);
}
const marca = join(curta, "node_modules", ".lock-instalado");
const lock = readFileSync(join(raiz, "package-lock.json"), "utf8");
if (!existsSync(marca) || readFileSync(marca, "utf8") !== lock) {
  rodar("npm ci --no-audit --no-fund", curta);
  writeFileSync(marca, lock);
}

rodar("npx expo prebuild --platform android --clean --no-install", curta);
rodar(`${windows ? ".\\gradlew.bat" : "./gradlew"} assembleRelease --no-daemon -q`, join(curta, "android"));

const saida = join(raiz, "android", "app", "build", "outputs", "apk", "release");
mkdirSync(saida, { recursive: true });
copyFileSync(join(curta, "android", "app", "build", "outputs", "apk", "release", "app-release.apk"), join(saida, "app-release.apk"));
console.log(`APK${emulador ? " DE EMULADOR (não publicar)" : ""}: android/app/build/outputs/apk/release/app-release.apk`);
if (!emulador) console.log("Agora: npm run publicar -- android/app/build/outputs/apk/release/app-release.apk");
