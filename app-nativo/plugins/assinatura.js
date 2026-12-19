// A assinatura do APK. O modelo do Expo assina o "release" com a chave de depuração, que é pública: qualquer um faria uma
// atualização falsa que o telefone aceita. Aqui o build usa a chave do Deye Bridge, que fica FORA do repositório
// (Documents\solar-chave-android). SOLAR_ASSINATURA é o caminho do chave.properties (arquivo, nome, senha); sem ela, o padrão
// é ..\..\solar-chave-android\chave.properties. É a MESMA chave do aplicativo anterior: o APK novo instala por cima dele.
const { existsSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { withAppBuildGradle } = require("expo/config-plugins");

const PADRAO = resolve(__dirname, "..", "..", "..", "solar-chave-android", "chave.properties");

const CONFIG = (arquivo) => `
        producao {
            def p = new Properties()
            file(${JSON.stringify(arquivo.replace(/\\/g, "/"))}).withInputStream { p.load(it) }
            storeFile new File(file(${JSON.stringify(arquivo.replace(/\\/g, "/"))}).parentFile, p.arquivo)
            storeType "pkcs12"
            storePassword p.senha
            keyAlias p.nome
            keyPassword p.senha
        }`;

module.exports = (config) => withAppBuildGradle(config, (c) => {
  const arquivo = resolve(process.env.SOLAR_ASSINATURA || PADRAO);
  if (!existsSync(arquivo)) throw new Error(`Não achei a chave de assinatura (${arquivo}). Defina SOLAR_ASSINATURA (README.md).`);
  const trocar = (de, para) => {
    if (c.modResults.contents.split(de).length !== 2) throw new Error(`plugins/assinatura: o build.gradle do Expo mudou (${de}).`);
    c.modResults.contents = c.modResults.contents.replace(de, () => para);
  };
  trocar("    signingConfigs {", `    signingConfigs {${CONFIG(arquivo)}`);
  const release = /(\n        release \{[\s\S]*?signingConfig )signingConfigs\.debug/;
  if (!release.test(c.modResults.contents)) throw new Error("plugins/assinatura: não achei a assinatura do release.");
  c.modResults.contents = c.modResults.contents.replace(release, "$1signingConfigs.producao");
  return c;
});
