# ─── Imagem base ─────────────────────────────────────────────────────────────
FROM python:3.11-slim

LABEL maintainer="deye-bridge"
LABEL description="Deye Bridge — Backend (API + Collector + WS Server)"

# Variáveis de build
ARG DEBIAN_FRONTEND=noninteractive

# Dependências do sistema (necessárias para passlib/bcrypt)
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    libffi-dev \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Instala dependências Python (camada cacheável)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copia o código de produção
COPY api.py collector.py ws_server.py ws_client.py \
     db.py config.py log_manager.py telegram_notifier.py \
     faturas.py usina.py ./

# Copia scripts utilitários (usados no entrypoint de init)
COPY scripts/ ./scripts/

# Diretório de dados persistido via volume
# O solar.db ficará em /data dentro do container (montado pelo compose)
ENV DB_PATH=/data/solar.db

# Cria o diretório de dados (será sobrescrito pelo volume em runtime)
RUN mkdir -p /data

# Script de entrypoint: inicializa o banco e depois executa o CMD
COPY docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh

EXPOSE 8000
EXPOSE 8765

ENTRYPOINT ["./docker-entrypoint.sh"]

# CMD padrão — sobrescrito pelo docker-compose por serviço
CMD ["python", "api.py"]
