# Como Usar o Deye Bridge (Sistema de Telemetria Solar)

Este documento explica como configurar, iniciar e utilizar o sistema completo de telemetria solar Deye Bridge, incluindo o backend (coletor, API, WebSocket) e o frontend (Dashboard Next.js).

## 1. Visão Geral da Arquitetura

O sistema é composto por 4 partes principais:
- **Collector (`collector.py`)**: Conecta-se ao inversor Deye via rede local (Modbus TCP), lê os dados, salva no banco de dados SQLite local e envia os dados em tempo real para o servidor WebSocket.
- **API REST (`api.py`)**: Fornece endpoints HTTP para consultar o histórico de dados salvos no banco de dados SQLite.
- **Servidor WebSocket (`ws_server.py`)**: Recebe os dados em tempo real do Collector e os retransmite (broadcast) para todos os clientes conectados (como o Dashboard).
- **Frontend Dashboard (`frontend/`)**: Aplicação web em Next.js que exibe os dados em tempo real e gráficos históricos.

## 2. Pré-requisitos

- **Python 3.9** ou superior
- **Node.js 18** ou superior (para o frontend)
- Acesso à rede local onde o inversor Deye (datalogger) está conectado.

---

## 3. Configuração e Execução do Backend

### Passo 3.1: Preparar o ambiente Python

Abra um terminal na pasta raiz do projeto (`solar/`) e execute:

```bash
# 1. Criar ambiente virtual
python -m venv venv

# 2. Ativar o ambiente virtual
# No Windows:
venv\Scripts\activate
# No Linux/macOS:
source venv/bin/activate

# 3. Instalar dependências
pip install -r requirements.txt

# 4. Inicializar o banco de dados SQLite
python setup_db.py
```

### Passo 3.2: Iniciar os Serviços do Backend

Você precisará de **3 terminais separados** (com o ambiente virtual ativado em todos eles) para rodar os serviços localmente:

**Terminal 1: Servidor WebSocket**
```bash
python ws_server.py
```
*(Este servidor rodará na porta 8765 por padrão e será responsável por enviar os dados em tempo real para o frontend)*

**Terminal 2: API REST**
```bash
python api.py
```
*(A API rodará em `http://localhost:8000` e fornecerá os dados históricos)*

**Terminal 3: Collector**
Antes de iniciar o collector, certifique-se de que o IP e o Serial Number (S/N) do seu inversor estão corretos. Você pode configurá-los no arquivo `config.py` ou através da interface web de configurações.
```bash
python collector.py
```
*(O collector começará a ler os dados do inversor a cada 30 segundos e enviá-los para o banco de dados e para o WebSocket)*

---

## 4. Configuração e Execução do Frontend (Dashboard)

Abra um **novo terminal** e navegue até a pasta `frontend/`:

```bash
cd frontend

# 1. Instalar as dependências do Node.js
npm install

# 2. Iniciar o servidor de desenvolvimento do Next.js
npm run dev
```

O Dashboard estará disponível no seu navegador em: **http://localhost:3000**

---

## 5. Como Usar o Dashboard

Ao acessar `http://localhost:3000` no seu navegador, você terá acesso às seguintes funcionalidades:

### 📊 Tela Principal (Tempo Real)
- Exibe a potência atual de geração solar (DC e AC), tensões, correntes e status do inversor.
- Os dados são atualizados automaticamente a cada leitura do inversor via WebSocket, sem precisar recarregar a página.
- Mostra a energia total gerada no dia e a temperatura interna do inversor.

### 📈 Histórico
- Navegue até a página de Histórico para visualizar gráficos de geração ao longo do dia.
- Os gráficos buscam dados da API REST para montar a curva de geração de energia.

### ⚙️ Configurações
- Na página de Configurações, você pode ajustar parâmetros do sistema, como o IP do inversor na rede local, porta, e intervalos de leitura.
- Estas configurações são salvas no banco de dados e lidas automaticamente pelo Collector.

---

## 6. Execução via Docker (Opcional / Produção)

Se preferir rodar o backend via Docker (ideal para servidores ou Raspberry Pi), você pode usar o `docker-compose.yml` fornecido:

```bash
# Na pasta raiz do projeto
docker-compose up -d --build
```

Isso iniciará o `collector` e a `api` em segundo plano. Para visualizar os logs:
```bash
docker logs -f deye_collector
docker logs -f deye_api
```
*(Nota: O servidor WebSocket `ws_server.py` e o frontend Next.js devem ser iniciados separadamente ou adicionados ao seu fluxo de deploy conforme a necessidade da sua infraestrutura).*
