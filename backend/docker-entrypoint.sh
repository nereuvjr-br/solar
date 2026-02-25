#!/bin/sh
# docker-entrypoint.sh
# Inicializa o banco de dados (idempotente) e executa o comando principal.
# É rodado com o volume /data já montado, garantindo que o DB seja criado
# no local correto antes de qualquer serviço tentar acessá-lo.

set -e

echo "[entrypoint] Inicializando banco de dados em ${DB_PATH:-/data/solar.db}..."
python scripts/init_db.py

echo "[entrypoint] Iniciando: $@"
exec "$@"
