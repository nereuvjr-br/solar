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
  Um aviso grave que continua aberto toca de novo de dia, até a pessoa marcar como lido neste telefone. Também avisa se o servidor ficar sem responder. O que toca, o horário de
  silêncio e o resumo do dia ficam em Mais, Avisos no celular.
- Atualização: ao abrir, lê `/aplicativo/versao.json` e oferece baixar `/aplicativo/deye-bridge.apk` (confere o sha256).

## O que cada tela faz

- **Início**: o que a usina está fazendo agora, o dinheiro economizado, o tempo e o sol na usina, a curva de hoje e os últimos dias.
  Diz quando é noite, quando o telefone está sem conexão e quando o inversor parou de mandar dados: são coisas diferentes.
  Os problemas em vigor são os da leitura mais recente e os que o servidor ainda tem em aberto, iguais no Painel e em Avisos.
- **Painel**: todas as medidas, as curvas de qualquer dia, a geração por dia e por mês (o mês em curso é comparado com o esperado
  para o mesmo número de dias), os gráficos e a tabela das contas, com filtro por casa e totais.
- **Contas**: adiciona as contas de luz em PDF. O aplicativo mostra o que leu e só guarda depois que a pessoa confere. Dá para
  remover uma conta e salvar tudo em planilha (CSV).
- **Mais**: Histórico (um dia ou até 30 dias seguidos), Usina, Avisos no celular, Logs e Conta. O master também vê Usuários e
  Configuração.
- **Gráficos**: tocar ou arrastar para os lados mostra a hora e o valor. Onde faltou leitura a linha é interrompida.
- **Atualizar**: puxar a tela para baixo busca de novo os dados dela.
- **Sem internet**: abre com os últimos dados e diz de quando eles são. As cópias ficam só no telefone e somem ao tocar em Sair.
- **Tempo**: a previsão vem do Open-Meteo, que recebe só a posição arredondada informada pelo servidor (`/sol`). Sem resposta, o
  cartão não aparece.

O servidor precisa ser atualizado **antes** do aplicativo: um servidor antigo guarda a conta em PDF sem esperar a pessoa conferir.

## Gerar e publicar

Precisa de Node 20+, JDK 17 e do Android SDK. A chave de assinatura fica **fora do repositório**
(`..\..\solar-chave-android\chave.properties` com `arquivo`, `nome` e `senha`; ou aponte com `SOLAR_ASSINATURA`). Faça cópia dela.

```powershell
cd app-nativo
npm ci
npm run typecheck
npm test             # as contas, os avisos, as telas, a sessão e o envio das contas em PDF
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
├── src/            # telas (Inicio, Completo, Contas, Avisos, Mais, Historico, Usina, AvisosCelular, Logs, Usuarios, Ajustes, Conta),
│                   # api.ts (endereço, sessão, login automático), dados.ts (WebSocket + REST), cache.ts (cópias para abrir sem rede),
│                   # tarefa.ts e regrasAvisos.ts (avisos em segundo plano), faturas.ts e envio.ts (contas de luz), sol.ts,
│                   # graficos.tsx e Calendario.tsx (desenhados aqui, sem módulo nativo)
├── testes/         # testes das regras, das contas e do texto das telas (telas.mjs), no Node, sem telefone
├── plugins/        # requisitos (minSdk 26, sem R8), rede (http só na rede de casa), assinatura (chave do Deye Bridge)
├── scripts/        # construir.mjs, publicar.mjs
├── producao.json   # servidor, local e certificado_sha256
└── app.json        # versão, permissões e plugins do Expo
```
