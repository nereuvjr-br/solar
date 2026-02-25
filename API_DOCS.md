# Documentação da API REST - Deye Bridge

A API REST do Deye Bridge foi desenvolvida utilizando **FastAPI** e fornece acesso completo aos dados de telemetria do inversor solar armazenados no banco de dados SQLite, além de permitir a configuração do sistema.

**URL Base Padrão:** `http://localhost:8000`
**Documentação Interativa (Swagger UI):** `http://localhost:8000/docs`
**Documentação Alternativa (ReDoc):** `http://localhost:8000/redoc`

---

## Autenticação e Segurança

A API utiliza **OAuth2 com Password Bearer** e tokens **JWT (JSON Web Tokens)**.
Com exceção da rota de login e do ping, **todas as rotas exigem autenticação**.

Para acessar as rotas protegidas, você deve enviar o token JWT no cabeçalho da requisição:
`Authorization: Bearer <seu_token_jwt>`

---

## 1. Autenticação

### `POST /v1/login`
Realiza o login no sistema e retorna o token de acesso JWT.

- **Tags:** Segurança
- **Content-Type:** `application/x-www-form-urlencoded`
- **Corpo da Requisição (Form Data):**
  - `username` (string, obrigatório): Nome de usuário (padrão: `admin`).
  - `password` (string, obrigatório): Senha do usuário (padrão: `admin`).

**Resposta de Sucesso (200 OK):**
```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer"
}
```

**Resposta de Erro (401 Unauthorized):**
```json
{
  "detail": "Usuário ou senha incorretos"
}
```

---

## 2. Telemetria

### `GET /v1/current`
Retorna o registro de telemetria mais recente armazenado no banco de dados.

- **Tags:** Telemetria
- **Autenticação:** Requerida (Bearer Token)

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
  "p_pv2": 2785,
  "v_l1": 220.1,
  "v_l2": 221.0,
  "v_l3": 219.5,
  "i_l1": 12.5,
  "i_l2": 12.4,
  "i_l3": 12.6,
  "f_grid": 60.01,
  "p_ativa_total": 5500,
  "fator_potencia": 0.99,
  "e_dia": 15.4,
  "e_total": 1250.5,
  "temp_inversor": 45.2,
  "status_code": 1,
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
- **Autenticação:** Requerida (Bearer Token)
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
- **Autenticação:** Requerida (Bearer Token)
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
- **Autenticação:** Requerida (Bearer Token)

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
- **Autenticação:** Requerida (Bearer Token)
- **Content-Type:** `application/json`
- **Corpo da Requisição (JSON):**
  *Todos os campos são opcionais. Envie apenas os que deseja alterar.*
  ```json
  {
    "inverter_ip": "192.168.1.105",
    "intervalo_normal": 15,
    "admin_user": "novo_admin",
    "admin_password": "nova_senha_segura"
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
- **Autenticação:** Requerida (Bearer Token)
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
- **Autenticação:** Requerida (Bearer Token)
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
