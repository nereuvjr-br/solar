#!/bin/sh
# docker-entrypoint.sh
# Inicializa o banco de dados (idempotente) e executa o comando principal.
# É rodado com o volume /data já montado, garantindo que o DB seja criado
# no local correto antes de qualquer serviço tentar acessá-lo.

set -e

# copia.py restaura um banco danificado: abrir o banco antes faria o container parar aqui, sem restaurar nada
case "$*" in
  *copia.py*) ;;
  *)
    echo "[entrypoint] Inicializando banco de dados em ${DB_PATH:-/data/solar.db}..."
    python scripts/init_db.py
    ;;
esac

echo "[entrypoint] Iniciando: $@"
exec "$@"
