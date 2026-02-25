"""
init_db.py — Script utilitário para inicialização manual do banco de dados.

Execute este script uma única vez (ou quantas vezes quiser — é idempotente)
para criar o arquivo SQLite e a tabela de telemetria:

    python init_db.py
"""

import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # backend/

import logging

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)

# Importa e executa a rotina de inicialização do banco
import db

if __name__ == "__main__":
    db.init_db()
    print(f"\nBanco de dados '{db.DB_PATH}' pronto para uso.")
    print(f"Tamanho atual: {os.path.getsize(db.DB_PATH)} bytes\n")
