// O app.json vale para o aplicativo de verdade. SOLAR_TESTE_LOCAL=http://10.0.2.2:3011 (só para testar no emulador contra um servidor
// de teste na própria máquina) troca o endereço "de casa"; o publicar.mjs recusa um APK assim.
module.exports = ({ config }) => {
  const teste = process.env.SOLAR_TESTE_LOCAL;
  if (!teste) return config;
  return { ...config, extra: { ...config.extra, local: teste, servidor: teste } };
};
