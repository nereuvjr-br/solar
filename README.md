# Deye Bridge — Sistema de Telemetria Solar

Sistema Python para coleta **completa** de dados do inversor **Deye SUN-10K-G02P1-EU-AM2** via **Modbus TCP / SolarmanV5**, com persistência em SQLite e exposição via API REST (FastAPI v2).

Captura: **DC** (PV1/PV2 — V, I, P calculada), **AC monofásico** (L1 — V, I; L2 e L3 ficam em 0), frequência, potência, fator de potência, acumuladores de energia e temperatura interna.

---

## Estrutura do Projeto

```
solar/
├── config.py               # ⚙️  Config centralizada — IP, S/N, mapa de registradores
├── db.py                   # 🗄️  Camada SQLite — schema completo + queries
├── collector.py            # 📡  Worker Modbus — loop de coleta com gestão noturna
├── api.py                  # 🌐  API REST FastAPI — endpoints /v1/*
├── setup_db.py             # 🔧  Setup inicial do banco (idempotente, com diagnóstico)
├── init_db.py              # 🔧  Alias legado para compatibilidade
├── requirements.txt        # 📦  Dependências Python
├── Dockerfile              # 🐳  Imagem Docker
├── docker-compose.yml      # 🐳  Orquestração dos dois serviços
├── deye-collector.service  # 🐧  Systemd — Collector
└── deye-api.service        # 🐧  Systemd — API
```

---

## 1. Configuração Inicial

Edite o arquivo `config.py` e ajuste:

```python
INVERTER_IP = "192.168.1.100"  # IP real do datalogger na sua rede
LOGGER_SN   = 2918759510       # S/N do datalogger (já configurado)
```

---

## 2. Rodando Localmente (desenvolvimento)

### Pré-requisitos
- Python 3.9+

### Passos

```bash
# 1. Crie e ative um ambiente virtual
python -m venv venv
source venv/bin/activate        # Linux/macOS
venv\Scripts\activate           # Windows

# 2. Instale as dependências
pip install -r requirements.txt

# 3. Inicialize o banco de dados
python setup_db.py

# 4. Inicie o Collector em um terminal
python collector.py

# 5. Inicie a API em outro terminal
python api.py
```

A API ficará disponível em: **http://localhost:8000**  
Documentação interativa (Swagger): **http://localhost:8000/docs**

---

## 3. Endpoints da API v1

| Método | Rota | Descrição |
|--------|------|-----------|
| `GET` | `/v1/current` | Último registro completo com status online/offline |
| `GET` | `/v1/history` | Série temporal para gráficos (filtros `start`, `end`, `limit`) |
| `GET` | `/v1/summary` | Totais do dia: kWh, pico de potência, temperatura máxima |

### Exemplos

```bash
# Leitura atual completa (DC + AC + acumuladores)
curl http://localhost:8000/v1/current

# Série do dia para gráficos
curl "http://localhost:8000/v1/history?start=2026-02-23&limit=2880"

# Período específico
curl "http://localhost:8000/v1/history?start=2026-02-23T08:00:00&end=2026-02-23T18:00:00"

# Resumo do dia de hoje
curl http://localhost:8000/v1/summary

# Resumo de um dia específico
curl "http://localhost:8000/v1/summary?day=2026-02-23"
```

---

## 4. Schema do Banco de Dados

Tabela: `telemetria_solar`

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | INTEGER PK | Autoincremento |
| `timestamp` | DATETIME | Hora da coleta |
| `v_pv1`, `v_pv2` | REAL | Tensão das strings DC (V) |
| `i_pv1`, `i_pv2` | REAL | Corrente das strings DC (A) |
| `p_pv1`, `p_pv2` | INTEGER | Potência DC calculada (W) |
| `v_l1`, `v_l2`, `v_l3` | REAL | Tensão AC por fase (V) |
| `i_l1`, `i_l2`, `i_l3` | REAL | Corrente AC por fase (A) |
| `f_grid` | REAL | Frequência da rede (Hz) |
| `p_ativa_total` | INTEGER | Potência ativa total (W) |
| `fator_potencia` | REAL | Fator de potência |
| `e_dia` | REAL | Energia gerada no dia (kWh) |
| `e_total` | REAL | Energia total histórica (kWh) |
| `temp_inversor` | REAL | Temperatura interna (°C) |
| `status_code` | INTEGER | 0=Repouso 1=Verificando 2=Gerando 3 e 5=Falha |

---

## 5. Mapeamento de Registradores Modbus

Leituras em 3 blocos contíguos (minimiza transações TCP):

| Bloco | Registradores | Conteúdo |
|-------|--------------|----------|
| A | 58 – 90 | Status, E_dia (÷10), E_total (÷10), V_L1 (÷10), I_L1 (÷10), frequência (÷100), potência de saída (÷10), temperatura |
| B | 109 – 112 | V_PV1 (÷10), I_PV1 (÷10), V_PV2 (÷10), I_PV2 (÷10) |
| C | 596 – 615 | Saída AC de outros modelos; só é lido se algum registrador for configurado nele |

### Dados do inversor (etiqueta do SUN-10K-G02P1-EU-AM2)

| Dado | Valor | Onde o sistema usa |
|------|-------|--------------------|
| Potência de saída | 10 kW nominal, 11 kW no máximo | `USINA_INVERSOR_W`, `USINA_INVERSOR_MAX_W` |
| Potência de placas | 13 kW no máximo (21 placas de 605 W) | `USINA_ENTRADA_MAX_W`, simulador |
| Corrente por entrada | 26 A (curto: 39 A), 2 entradas | `USINA_I_MAX_MPPT_A`, aviso de sol desperdiçado |
| Tensão das placas | 70 a 500 V para trabalhar, 550 V no máximo | texto do simulador |
| Rede | monofásica, 220 V, 60 Hz, até 50 A | avisos de tensão: abaixo de 202 V ou acima de 238 V |
| Temperatura | −25 a 60 °C **do ar em volta** | não é o limite do sensor interno (aviso em 65 °C, grave em 75 °C) |

Lido no próprio inversor (registradores 27 a 30): ele se desliga da rede acima de 242 V, abaixo de 176 V e fora de 57,5 a 62 Hz. A
tensão medida nele sobe com a geração, então passa dos 231 V que a ANEEL considera adequados no relógio sem que isso seja defeito.

O simulador parte da média que a usina gera de verdade. Separar as strings nas duas entradas rende cerca de 3% (0 a 5%), calculado com as
leituras de 19 a 22/12/2026; o valor fica em `USINA_GANHO_LIGACAO_PCT`, em `backend/config.py`.

---

## 6. Gestão de Estado Noturno

O Collector gerencia automaticamente a transição online/offline:

- **Operação normal:** coleta a cada **30 segundos**
- **Inversor offline** (sem sol): aguarda **5 minutos** e loga: `"Inversor Offline - Aguardando luz solar"`
- **Retorno online:** loga `"Inversor Online — retomando coleta normal"`
- Erros repetidos no mesmo estado offline **não** geram logs redundantes

---

## 7. Deploy como Serviço Linux (systemd)

> Testado no Proxmox/LXC (Debian/Ubuntu) e Raspberry Pi OS.

```bash
# 1. Copie o projeto para /opt/deye-bridge
sudo cp -r . /opt/deye-bridge

# 2. Crie o virtualenv e instale as dependências
cd /opt/deye-bridge
python3 -m venv venv
venv/bin/pip install -r requirements.txt

# 3. Inicialize o banco
venv/bin/python setup_db.py

# 4. Instale as units systemd
sudo cp deye-collector.service /etc/systemd/system/
sudo cp deye-api.service /etc/systemd/system/

# 5. Habilite e inicie os serviços
sudo systemctl daemon-reload
sudo systemctl enable --now deye-collector deye-api

# 6. Verifique o status
sudo systemctl status deye-collector deye-api

# Logs em tempo real
journalctl -fu deye-collector
journalctl -fu deye-api
```

> **Importante:** Edite o campo `User=` nos arquivos `.service` para o usuário correto do seu sistema.

---

## 8. Deploy com Docker / Docker Compose

```bash
# Suba os dois serviços
docker compose up -d --build

# Logs
docker logs -f deye_collector
docker logs -f deye_api

# Para os serviços
docker compose down
```

Para sobrescrever o IP do inversor sem rebuildar:

```bash
echo "INVERTER_IP=192.168.1.50" > .env
docker compose up -d --build
```

### Cópia de segurança

A API copia o banco **todo dia, logo depois da meia-noite**, para a pasta `copias/` do servidor (mude com `COPIAS_DIR` no `.env`;
o melhor é outro disco). Cada cópia é conferida antes de valer. Ficam os últimos 14 dias e a primeira de cada um dos últimos 12 meses.
Se passar dois dias sem uma cópia boa, sai o aviso `copia_atrasada`.

As cópias têm **contas de luz, usuários e senhas de acesso**: não as coloque em pasta pública. Elas não incluem o `.env` nem a chave
que assina o aplicativo, que também precisam de cópia. Guarde uma em outro lugar: se o disco do servidor quebrar, a pasta `copias/` vai junto.

```bash
docker compose exec api python copia.py            # faz uma cópia agora (esta nunca é apagada sozinha)
sudo ls -lh copias/                                # as cópias que existem
sudo chown $USER copias                            # uma vez só: as próximas cópias ficam com o seu usuário, e não com o root

# Restaurar: para tudo, troca o banco e liga de novo. O banco atual não é apagado, só muda de nome.
docker compose stop api collector ws_server &&
docker compose run --rm --no-deps api python copia.py restaurar solar-2026-12-22.db.gz &&
docker compose up -d
```

Usuários e PINs também voltam ao que eram no dia da cópia: confira-os depois de restaurar.

---

## 9. Integração com Next.js (Frontend)

Configure o CORS em `api.py` para o domínio do seu frontend em produção:

```python
allow_origins=["http://seu-dominio.com", "http://localhost:3000"],
```

Exemplo de fetch no Next.js:

```typescript
// app/solar/page.tsx  ou  pages/index.tsx
const res  = await fetch("http://IP-DO-SERVIDOR:8000/v1/current");
const data = await res.json();

// Campos disponíveis:
// data.p_ativa_total, data.e_dia, data.e_total
// data.v_pv1, data.p_pv1, data.v_pv2, data.p_pv2
// data.v_l1, data.v_l2, data.v_l3
// data.temp_inversor, data.status_code, data.online
```

---

## 10. Arquitetura WebSocket (Tempo Real)

Para dados em tempo real no dashboard sem polling, o sistema inclui uma camada WebSocket:

```
┌─────────────┐  Modbus TCP  ┌─────────────┐  WS push  ┌──────────────────┐  broadcast  ┌──────────────┐
│ Inversor    │ ──────────▶  │  RPi        │ ────────▶ │  ws_server.py    │ ──────────▶ │  Next.js     │
│ Deye        │              │  collector  │           │  (nuvem/VPS)     │             │  (browser)   │
│             │              │  ws_client  │           │  :8765           │             │              │
└─────────────┘              └─────────────┘           └──────────────────┘             └──────────────┘
                                    │
                                    ▼ também grava
                             ┌─────────────┐
                             │  SQLite     │
                             │  solar.db   │
                             └─────────────┘
```

### Rotas WebSocket do servidor
| Rota | Quem conecta | Função |
|------|-------------|--------|
| `/ws/device` | RPi (`ws_client.py`) | Envia telemetria (produtor) |
| `/ws/dashboard` | Browser / Next.js | Recebe broadcast (consumidor) |

### Configuração no RPi (`config.py`)
```python
WS_SERVER_URL   = "ws://seu-servidor-nuvem.com:8765/ws/device"
WS_SECRET_TOKEN = "meu-token-secreto"  # Token compartilhado com o servidor
WS_ENABLED      = True
```

### Deploy do servidor WS na nuvem (VPS)
```bash
# Copie apenas ws_server.py e requirements.txt para o servidor
pip install websockets
WS_SECRET_TOKEN=meu-token-secreto python ws_server.py

# Ou via systemd:
sudo cp deye-ws-server.service /etc/systemd/system/
sudo systemctl enable --now deye-ws-server
```

### Hook Next.js (`useSolarTelemetry.ts`)
Copie o arquivo `useSolarTelemetry.ts` para `hooks/` no seu projeto Next.js:

```typescript
// app/dashboard/page.tsx
"use client";
import { useSolarTelemetry } from "@/hooks/useSolarTelemetry";

export default function Dashboard() {
  const { data, status } = useSolarTelemetry();

  if (!data) return <p>Aguardando dados... ({status})</p>;

  return (
    <div>
      <p>Potência: {data.p_ativa_total} W</p>
      <p>Energia hoje: {data.e_dia} kWh</p>
      <p>Temperatura: {data.temp_inversor} °C</p>
    </div>
  );
}
```

Defina a URL no `.env.local` do Next.js:
```env
WS_SERVER_URL=http://localhost:8765   # o tempo real passa pelo frontend
```

## Usuários e acesso pela internet

- **Administrador (master):** o primeiro usuário é sempre o `nereuvjr` (mude com `USUARIO_MASTER` no `.env`). Abra o painel e use o código que aparece com `docker logs deye_api 2>&1 | grep Código`. Só ele cria usuários na página **Usuários** e mexe em **Configuração**; os outros veem o resto do painel e trocam o próprio PIN.
- **Ninguém lembra o PIN:** `docker exec -it deye_api python usuarios.py senha <usuario>`.
- **Domínio:** aponte o proxy HTTPS só para a porta 3000, com suporte a WebSocket e enviando `X-Forwarded-Proto`. As portas 8000 e 8765 ficam restritas ao servidor.

---

## Aplicativo Android

O aplicativo nativo fica em [`app-nativo/`](app-nativo/README.md): todas as telas do painel, avisos como notificação do celular
(com o aplicativo fechado também) e login automático. Os APKs são entregues pelo próprio site em `/aplicativo/deye-bridge.apk`
(a pasta `aplicativo/` não vai para o Git); o aplicativo avisa quando há versão nova. Como gerar e publicar: `app-nativo/README.md`.
