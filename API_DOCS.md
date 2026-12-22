# Documentação da API REST - Deye Bridge

A API REST do Deye Bridge foi desenvolvida utilizando **FastAPI** e fornece acesso completo aos dados de telemetria do inversor solar armazenados no banco de dados SQLite, além de permitir a configuração do sistema.

**URL Base Padrão:** `http://localhost:8000`
**Documentação Interativa (Swagger UI):** `http://localhost:8000/docs`
**Documentação Alternativa (ReDoc):** `http://localhost:8000/redoc`

---

## Autenticação e Segurança

Todas as rotas exigem login, menos `GET /v1/acesso`, `POST /v1/primeiro-usuario`, `POST /v1/login` e `POST /v1/logout`.
O login abre uma sessão de 30 dias em um cookie `HttpOnly` chamado `sessao`, que deve ir em cada requisição.
Só o **master** (`nereuvjr`) cria e exclui usuários e mexe nas configurações; as rotas de `/v1/usuarios` (menos trocar o próprio PIN) e as de configuração respondem 403 para os demais. O tempo real (`/ws/dashboard`) usa a mesma sessão.

No Docker, as portas 8000 e 8765 só respondem no próprio servidor. De fora, use a porta 3000: `/api/solar/*` leva a `/v1/*`.

---

## 1. Acesso

| Rota | Corpo (JSON) | O que faz |
|---|---|---|
| `GET /v1/acesso` | | Diz se falta criar o primeiro usuário |
| `POST /v1/primeiro-usuario` | `codigo`, `senha` | Cria o master, com o código mostrado no terminal da API. O nome é sempre `nereuvjr` |
| `POST /v1/login` | `login`, `senha` | Entra. `senha` é o PIN de 6 números. Após 5 erros em 15 minutos, responde 429 |
| `POST /v1/logout` | | Encerra a sessão |
| `GET /v1/eu` | | Usuário da sessão e se é o master |
| `POST /v1/eu/senha` | `atual`, `senha` | Troca o próprio PIN e encerra as outras sessões |
| `GET /v1/usuarios` | | Lista os usuários (master) |
| `POST /v1/usuarios` | `login`, `senha` | Cria um usuário (master) |
| `POST /v1/usuarios/{id}/senha` | `senha` | Define novo PIN para outro usuário (master) |
| `DELETE /v1/usuarios/{id}` | | Exclui um usuário e encerra o acesso dele (master) |

Exemplo: `curl -c cookies -H 'Content-Type: application/json' -d '{"login":"...","senha":"..."}' http://localhost:8000/v1/login` e depois `curl -b cookies http://localhost:8000/v1/current`.

---

## 2. Telemetria

### `GET /v1/current`
Retorna o registro de telemetria mais recente armazenado no banco de dados.

- **Tags:** Telemetria
- **Autenticação:** Requerida (sessão)

**Resposta de Sucesso (200 OK):**
```json
{
  "id": 1542,
  "timestamp": "2026-02-23 14:30:00",
  "v_pv1": 350.5,
  "i_pv1": 8.2,
  "p_pv1": 2874,
  "v_pv2": 348.2,
  "i_pv2": 8.0,
  "p_pv2": 2786,
  "v_l1": 228.1,
  "v_l2": 0.0,
  "v_l3": 0.0,
  "i_l1": 24.2,
  "i_l2": 0.0,
  "i_l3": 0.0,
  "f_grid": 60.01,
  "p_ativa_total": 5500,
  "fator_potencia": 0.99,
  "e_dia": 15.4,
  "e_total": 1250.5,
  "temp_inversor": 45.2,
  "status_code": 2,
  "inversor_status": "Gerando",
  "online": true,
  "delta_s": 15
}
```
*Nota: O campo `online` será `true` se a última leitura ocorreu há menos de 2 minutos (120 segundos).*

---

### `GET /v1/history`
Retorna a série temporal de registros para construção de gráficos, permitindo filtragem por período.

- **Tags:** Telemetria
- **Autenticação:** Requerida (sessão)
- **Parâmetros de Query:**
  - `start` (string, opcional): Início do período (ISO 8601: `YYYY-MM-DD` ou `YYYY-MM-DDTHH:MM:SS`). Ex: `2026-02-23`.
  - `end` (string, opcional): Fim do período (ISO 8601: `YYYY-MM-DD` ou `YYYY-MM-DDTHH:MM:SS`). Ex: `2026-02-23T23:59:59`.
  - `limit` (integer, opcional): Máximo de pontos retornados. Padrão: `1440` (equivalente a 1 dia com 1 leitura por minuto). Máximo: `10000`.

**Resposta de Sucesso (200 OK):**
```json
{
  "count": 1440,
  "filters": {
    "start": "2026-02-23",
    "end": "2026-02-23T23:59:59",
    "limit": 1440
  },
  "data": [
    {
      "timestamp": "2026-02-23 08:00:00",
      "p_ativa_total": 1200,
      "v_pv1": 300.0,
      "...": "..."
    }
  ]
}
```

---

### `GET /v1/summary`
Retorna os totais e picos de geração de um dia específico. Útil para widgets de resumo.

- **Tags:** Telemetria
- **Autenticação:** Requerida (sessão)
- **Parâmetros de Query:**
  - `day` (string, opcional): Dia no formato `YYYY-MM-DD`. Se omitido, retorna o resumo do dia atual (hoje).

**Resposta de Sucesso (200 OK):**
```json
{
  "kwh_dia": 25.4,
  "pico_potencia_w": 8500,
  "temp_maxima_c": 52.1,
  "total_leituras": 720,
  "primeira_leitura": "2026-02-23 06:15:00",
  "ultima_leitura": "2026-02-23 18:30:00",
  "dia": "2026-02-23"
}
```

---

## 3. Configuração do Sistema

### `GET /v1/config`
Retorna as configurações atuais do sistema carregadas em memória.

- **Tags:** Configuração
- **Autenticação:** Requerida (sessão)

**Resposta de Sucesso (200 OK):**
```json
{
  "inverter_ip": "192.168.1.100",
  "inverter_port": 8899,
  "logger_sn": 2918759510,
  "intervalo_normal": 30,
  "intervalo_noturno": 300,
  "ws_enabled": true,
  "ws_server_url": "ws://localhost:8765/ws/device",
  "ws_secret_token": "meu-token-secreto",
  "api_host": "0.0.0.0",
  "api_port": 8000
}
```

---

### `POST /v1/config`
Atualiza as configurações do sistema em memória (hot-reload) e persiste as alterações no banco de dados SQLite.

- **Tags:** Configuração
- **Autenticação:** Requerida (sessão)
- **Content-Type:** `application/json`
- **Corpo da Requisição (JSON):**
  *Todos os campos são opcionais. Envie apenas os que deseja alterar.*
  ```json
  {
    "inverter_ip": "192.168.1.105",
    "intervalo_normal": 15,
    "inverter_ip": "192.168.1.100"
  }
  ```

**Resposta de Sucesso (200 OK):**
```json
{
  "updated": ["inverter_ip", "intervalo_normal"],
  "config": {
    "inverter_ip": "192.168.1.105",
    "inverter_port": 8899,
    "...": "..."
  }
}
```

---

### `POST /v1/test_connection`
Testa a conexão Modbus TCP com o inversor utilizando os parâmetros fornecidos. Tenta ler o registrador de status (Reg 59) para validar a comunicação.

- **Tags:** Configuração
- **Autenticação:** Requerida (sessão)
- **Corpo da Requisição (JSON):**
  *Opcional. Se omitido, usa as configurações atuais.*
  ```json
  {
    "inverter_ip": "192.168.1.100",
    "inverter_port": 8899,
    "logger_sn": 2918759510
  }
  ```

**Resposta de Sucesso (200 OK):**
```json
{
  "success": true,
  "message": "Conexão estabelecida com sucesso! Status lido: 1"
}
```

**Resposta de Falha (200 OK com success=false):**
```json
{
  "success": false,
  "message": "Falha na conexão: [Errno 113] No route to host"
}
```

---

### `POST /v1/test_ws`
Testa a conexão com o servidor WebSocket configurado.

- **Tags:** Configuração
- **Autenticação:** Requerida (sessão)
- **Corpo da Requisição (JSON):**
  *Opcional. Se omitido, usa as configurações atuais.*
  ```json
  {
    "ws_server_url": "ws://localhost:8765/ws/device",
    "ws_secret_token": "meu-token-secreto"
  }
  ```

**Resposta de Sucesso (200 OK):**
```json
{
  "success": true,
  "message": "Conectado com sucesso ao servidor WebSocket."
}
```

---

## 4. Sistema

### `GET /v1/sol`
Nascer e pôr do sol de hoje e o período de sol firme, no horário do servidor. É calculado a partir da data e da posição, sem internet.

- **Tags:** Sistema
- **Autenticação:** Requerida (sessão)

**Resposta de Sucesso (200 OK):**
```json
{
  "dia": "2026-12-21",
  "nascer": "05:03",
  "por": "17:40",
  "firme_das": "06:03",
  "firme_ate": "16:55",
  "latitude": -8.0,
  "longitude": -35.0
}
```
*Nota: `firme_das` é o nascer + 60 min e `firme_ate` é o pôr - 45 min. Nesse período a usina tem de estar gerando; fora dele, o silêncio do inversor é normal. A posição vem arredondada em 1 casa.*

---

### `GET /v1/usina`
Gerado x previsto em projeto, entradas do inversor em uso e os limites da etiqueta que o simulador usa.

- **Tags:** Usina
- **Autenticação:** Requerida (sessão)

Campos da etiqueta: `inversor_w` (nominal), `inversor_max_w`, `entrada_max_w` (placas), `placas_max` (quantas placas cabem), `i_max_mppt_a`
(por entrada) e `ganho_ligacao_pct` (quanto a mais a usina geraria com uma string em cada entrada, em %).

---

### `GET /v1/ping`
Retorna o estado básico da API para teste de conectividade (Health Check).

- **Tags:** Sistema
- **Autenticação:** Não requerida

**Resposta de Sucesso (200 OK):**
```json
{
  "status": "online",
  "server_time": "2026-02-23T14:35:22.123456"
}
```

---

## Alertas

Os alertas são criados pelo coletor (e pelo vigia da API, quando o coletor para). Cada `alert_id` tem no máximo **uma linha ativa**:

- o mesmo problema continuando só atualiza a linha (`message` e `ultima_vez`);
- se ele volta menos de 30 minutos depois de resolvido, a mesma linha é reaberta e `ocorrencias` aumenta;
- se fica mais grave, a linha antiga é encerrada e nasce outra, com id novo.

| `alert_id` | Gravidade | Quando aparece |
|---|---|---|
| `fault` | critical | O inversor informou falha (código 3 ou 5) |
| `fault_unknown` | warning | Código fora dos conhecidos (0, 1 e 2) por 1 min |
| `sem_producao` | critical | Sol firme, placas acima de 150 V e saída abaixo de 50 W por 15 min |
| `offline` | critical | 5 min sem o inversor responder, com sol firme |
| `sem_dados` | critical | 15 min sem leitura nova, com sol firme e sem `offline` aberto (o coletor parou) |
| `temp_crit` / `temp_warn` | critical / warning | 75 °C / 65 °C ou mais por 1 min |
| `v_grid_low` / `v_grid_high` | warning | Tensão abaixo de 202 V ou acima de 238 V por 1 min, ou parada da usina logo depois de passar de 238 V (o inversor se desliga em 176 V e em 242 V). O de tensão alta só encerra com a usina gerando |
| `freq` | warning | Frequência fora de 59,5 a 60,5 Hz por 1 min, com o inversor gerando |
| `i_pv1_limite` / `i_pv2_limite` | warning | Corrente no limite da entrada (sol desperdiçado); um por dia |
| `disco_cheio` | warning | Menos de 10% ou de 5 GB livres no servidor; um por dia |
| `copia_atrasada` | warning | Nenhuma cópia de segurança boa nos últimos 2 dias; um por dia |
| `fora_do_ar` | info | O sistema ficou desligado com sol firme; já nasce resolvido |

Com um `intervalo_normal` maior que o padrão (2 s), o aviso de uma medida sai na primeira leitura depois do tempo indicado.

### `GET /v1/alertas`

- **Tags:** Alertas
- **Autenticação:** Requerida (sessão)
- **Parâmetros de Query:**
  - `apenas_nao_lidos` e `apenas_ativos` (boolean, opcionais).
  - `limite` (integer, opcional): Máximo de registros. Padrão: `100`. Máximo: `500`.
  - `depois_de` (integer, opcional): Só os de id maior que este, inclusive resolvidos e lidos, em ordem crescente de id.
  - `ids` (string, opcional): Só estes ids, separados por vírgula (até 50; ignora `limite`), em ordem crescente de id.
  - Em `depois_de` e `ids`, um número negativo ou maior que 9223372036854775807 responde 422.

**Resposta de Sucesso (200 OK):**
```json
{
  "alertas": [
    {
      "id": 142,
      "timestamp": "2026-12-21 14:54:10",
      "alert_id": "offline",
      "severity": "critical",
      "title": "Sem comunicação com o inversor",
      "message": "O sol já está firme e o inversor não responde há mais de 5 minutos. ...",
      "resolved": 1,
      "resolved_at": "2026-12-21 15:01:22",
      "lido": 0,
      "lido_at": null,
      "ultima_vez": "2026-12-21 15:00:40",
      "ocorrencias": 1
    }
  ],
  "total_nao_lidos": 1,
  "banco_id": "9f2c4e7a1b3d5f60",
  "maior_id": 142
}
```
*Nota: `banco_id` identifica o banco de dados e `maior_id` é o maior id já criado (0 se não há nenhum). Se `banco_id` mudar ou `maior_id` diminuir, o banco foi recriado ou restaurado, e quem guarda o último id visto deve recomeçar. `ultima_vez` é nulo em registros antigos.*

### Outras rotas

| Rota | Corpo (JSON) | O que faz |
|---|---|---|
| `GET /v1/alertas/count` | | Quantos alertas não foram lidos |
| `POST /v1/alertas/lido` | `ids` | Marca como lidos |
| `POST /v1/alertas/lidos-todos` | | Marca todos como lidos |
