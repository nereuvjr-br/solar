"""
setup_db.py — Script de configuração inicial do banco de dados.

Execute ANTES de iniciar o Collector ou a API pela primeira vez:

    python setup_db.py

O script é idempotente: pode ser executado quantas vezes quiser sem
destruir dados existentes (usa CREATE TABLE IF NOT EXISTS internamente).

Saída esperada:
    [OK] Banco de dados criado/verificado em: solar.db
    [OK] Tabela 'telemetria_solar' pronta.
    [OK] Índice 'idx_ts' criado/verificado.
    Tamanho do arquivo: XXXX bytes
"""

import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # backend/

import logging

# Configura logging simples para o script de setup
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("setup_db")


def main() -> None:
    # Importa config e db (mesma raiz do projeto)
    try:
        import db
        from config import DB_PATH
    except ImportError as e:
        logger.error("Falha ao importar módulos do projeto: %s", e)
        logger.error("Execute este script a partir do diretório raiz do projeto.")
        sys.exit(1)

    logger.info("Inicializando banco de dados em: %s", os.path.abspath(DB_PATH))

    try:
        db.init_db()
    except Exception as e:
        logger.error("Erro ao inicializar o banco: %s", e, exc_info=True)
        sys.exit(1)

    # Verifica se o arquivo foi criado
    if not os.path.exists(DB_PATH):
        logger.error("Arquivo '%s' não foi criado. Verifique permissões.", DB_PATH)
        sys.exit(1)

    tamanho = os.path.getsize(DB_PATH)
    logger.info("[OK] Banco de dados criado/verificado em: %s", DB_PATH)
    logger.info("[OK] Tabela 'telemetria_solar' pronta.")
    logger.info("[OK] Índice 'idx_ts' criado/verificado.")
    logger.info("Tamanho do arquivo: %d bytes", tamanho)

    # Exibe a estrutura da tabela para confirmação
    import sqlite3
    conn = sqlite3.connect(DB_PATH)
    try:
        cursor = conn.execute("PRAGMA table_info(telemetria_solar)")
        colunas = cursor.fetchall()
        if colunas:
            print("\nEstrutura da tabela 'telemetria_solar':")
            print(f"  {'#':<4} {'Nome':<20} {'Tipo':<10} {'NotNull':<8} {'Default'}")
            print("  " + "-" * 55)
            for col in colunas:
                print(f"  {col[0]:<4} {col[1]:<20} {col[2]:<10} {col[3]:<8} {col[4] or ''}")
        else:
            logger.warning("Tabela criada mas não retornou colunas — verifique o banco.")
    finally:
        conn.close()

    print("\n✓ Setup concluído. Você pode iniciar o Collector e a API.\n")


if __name__ == "__main__":
    main()
