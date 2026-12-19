# Deye Bridge — aplicativo Android

Aplicativo nativo (React Native + Expo) do painel solar. Mostra a usina ao vivo, as contas de luz, o histórico, os logs e, para o
usuário master, a configuração e os usuários. Os **avisos chegam como notificação do telefone**, com o aplicativo aberto ou fechado.

- Pacote `br.com.deyebridge.painel`, assinado com a chave do Deye Bridge, a mesma do aplicativo anterior (instala por cima).
- Entra com usuário e PIN do painel e guarda os dois no cofre do telefone (Android Keystore) para entrar sozinho quando a sessão
  de 30 dias acabar. Sair (Mais, Conta e aplicativo) apaga tudo.
- Acha o servidor sozinho: tenta `local` (rede de casa, só http dessa rede) e, se não responder em 1,5 s, usa `servidor` (https).
  Os dois endereços ficam em `producao.json`.
- Avisos: com o aplicativo aberto, pergunta ao servidor a cada minuto; fechado, uma tarefa em segundo plano (WorkManager) faz o
  mesmo a cada 15 minutos, o mínimo do Android. Não é instantâneo. Push de verdade exigiria Firebase (não usado).
- Atualização: ao abrir, lê `/aplicativo/versao.json` e oferece baixar `/aplicativo/deye-bridge.apk` (confere o sha256).

## Gerar e publicar

Precisa de Node 20+, JDK 17 e do Android SDK. A chave de assinatura fica **fora do repositório**
(`..\..\solar-chave-android\chave.properties` com `arquivo`, `nome` e `senha`; ou aponte com `SOLAR_ASSINATURA`). Faça cópia dela.

```powershell
cd app-nativo
npm ci
npm run typecheck
npm run apk          # gera android\app\build\outputs\apk\release\app-release.apk
npm run publicar -- android/app/build/outputs/apk/release/app-release.apk
```

`npm run publicar` confere o endereço de dentro do APK, a versão (`app.json`) e o certificado (`certificado_sha256` em
`producao.json`) e só então grava `..\aplicativo\deye-bridge.apk` e `versao.json`. Depois copie os dois para `~/solar/aplicativo/`
no servidor (o container do site entrega essa pasta em `/aplicativo/`); não precisa reconstruir o Docker.
**Aumente `versionCode` e `version` em `app.json` a cada versão**, senão os telefones não veem a atualização.

Observações do build no Windows:

- O caminho de arquivos passa de 260 caracteres nos módulos nativos. `scripts/construir.mjs` copia o projeto para uma pasta curta
  (`C:\s`, ou `SOLAR_CONSTRUIR_EM`) com robocopy e faz o build lá; o APK volta para `android\app\build\outputs\apk\release\`.
- O R8 (encolher o código) está desligado em `plugins/requisitos.js`: ele removia classes que o WorkManager carrega por reflexão
  e o aplicativo fechava ao abrir.
- `npm run apk -- --emulador` inclui a arquitetura x86_64 para o emulador (APK maior, **nunca publicar**).
- `SOLAR_TESTE_LOCAL=http://10.0.2.2:3011` aponta o aplicativo para um servidor de teste local; o `publicar` recusa esse APK.

## Estrutura

```
app-nativo/
├── src/            # telas (Inicio, Completo, Contas, Avisos, Mais, Historico, Usina, Logs, Usuarios, Ajustes, Conta),
│                   # api.ts (endereço, sessão, login automático), dados.ts (WebSocket + REST), tarefa.ts (avisos em segundo plano)
├── plugins/        # requisitos (minSdk 26, sem R8), rede (http só na rede de casa), assinatura (chave do Deye Bridge)
├── scripts/        # construir.mjs, publicar.mjs
├── producao.json   # servidor, local e certificado_sha256
└── app.json        # versão, permissões e plugins do Expo
```
