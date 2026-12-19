// Só a internet com https, EXCETO o endereço da rede de casa (http), que o aplicativo usa quando o telefone está no Wi-Fi do
// servidor. A lista vem de producao.json: nada mais pode falar sem criptografia.
const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { withAndroidManifest, withDangerousMod } = require("expo/config-plugins");
const { local } = require("../producao.json");

const host = new URL(process.env.SOLAR_TESTE_LOCAL || local).hostname;
const XML = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">${host}</domain>
    </domain-config>
</network-security-config>
`;

module.exports = (config) => {
  config = withDangerousMod(config, ["android", (c) => {
    const pasta = join(c.modRequest.platformProjectRoot, "app", "src", "main", "res", "xml");
    mkdirSync(pasta, { recursive: true });
    writeFileSync(join(pasta, "network_security_config.xml"), XML);
    return c;
  }]);
  return withAndroidManifest(config, (c) => {
    const app = c.modResults.manifest.application[0];
    app.$["android:networkSecurityConfig"] = "@xml/network_security_config";
    delete app.$["android:usesCleartextTraffic"];
    return c;
  });
};
