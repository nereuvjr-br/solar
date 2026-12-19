# Aplicativo Android

Abre o painel em tela cheia, usando o Chrome do aparelho. As telas vêm do servidor: ao atualizar o painel, o aplicativo já mostra a versão nova, sem gerar outro APK.

## Gerar o APK

Precisa de Java 17 e do Android SDK 36.

1. Crie a chave de assinatura **fora do repositório** e, ao lado dela, um `chave.properties` com `arquivo`, `nome` e `senha`. Guarde uma cópia: sem ela não dá para atualizar o aplicativo já instalado.
2. Crie `android/local.properties`:

   ```properties
   sdk.dir=C\:/caminho/do/Android/Sdk
   painel.host=painel.seudominio.com.br
   chave.properties=C\:/caminho/da/chave/chave.properties
   ```
3. Rode `gradlew.bat publicar`. O APK e o `versao.json` saem em `aplicativo/`, ao lado do `docker-compose.yml`.

Para uma versão nova, aumente `codigoVersao` e `nomeVersao` no topo de `app/build.gradle` e rode `publicar` de novo. Quem tiver o aplicativo instalado vê, no painel, o aviso para baixar a atualização. Só vale a pena gerar APK novo quando o próprio aplicativo mudar (ícone, nome, permissões); as telas novas do painel chegam sozinhas.

## Oferecer o download no painel

Envie a pasta `aplicativo/` para o servidor, ao lado do `docker-compose.yml`, e rode `docker compose restart frontend`. O link aparece no menu e, em celular Android, também na tela inicial.

## Ligar o aplicativo ao domínio

Sem este vínculo o aplicativo funciona, mas mostra a barra de endereço. No `.env` do servidor:

```
ANDROID_APP_ID=br.com.deyebridge.painel
ANDROID_CERT_SHA256=<impressão SHA-256 da chave, com dois-pontos>
```

A impressão aparece com `keytool -list -v -keystore <arquivo>`. O resultado fica em `https://<domínio>/.well-known/assetlinks.json`.
