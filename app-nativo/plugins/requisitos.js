// O mínimo do aparelho: Android 8 (API 26), o mesmo do aplicativo anterior. Só processadores de celular (64 e 32 bits).
// SOLAR_EMULADOR=1 inclui o processador de computador (x86_64), só para testar no emulador do Windows.
const { withGradleProperties } = require("expo/config-plugins");

const ARQUITETURAS = process.env.SOLAR_EMULADOR === "1" ? "arm64-v8a,armeabi-v7a,x86_64" : "arm64-v8a,armeabi-v7a";
// Sem "minify": o R8 removia classes que o WorkManager (os avisos em segundo plano) carrega por reflexão e o aplicativo fechava ao
// abrir. O APK fica maior e o aplicativo, estável (o mesmo problema que o aplicativo anterior teve).
const PROPRIEDADES = {
  "android.minSdkVersion": "26",
  reactNativeArchitectures: ARQUITETURAS,
  "android.enableMinifyInReleaseBuilds": "false",
  "android.enableShrinkResourcesInReleaseBuilds": "false",
};

module.exports = (config) => withGradleProperties(config, (c) => {
  c.modResults = c.modResults.filter((x) => !(x.type === "property" && x.key in PROPRIEDADES));
  for (const [key, value] of Object.entries(PROPRIEDADES)) c.modResults.push({ type: "property", key, value });
  return c;
});
