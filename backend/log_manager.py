"""
log_manager.py — Sistema de logs unificado do SolarBridge.

Responsabilidades:
  1. Capturar logs de TODOS os módulos Python (api, collector, ws_server, ws_client, db, etc.)
  2. Persistir no banco SQLite (tabela `system_logs`) para consulta histórica.
  3. Transmitir logs em tempo real via WebSocket interno para o frontend.
  4. Expor handler de logging padrão do Python para integração com `logging.getLogger`.

Fluxo:
  logger.info/warning/error(...)
    → DBLogHandler (persiste no banco)
    → StreamHandler (saída no terminal)

API de consulta via api.py:
  GET /v1/logs?nivel=&source=&limite=&desde=
"""

import logging
import sqlite3
import threading
from datetime import datetime
from typing import Optional, List, Dict, Any

from config import DB_PATH

# ─── Níveis aceitos ───────────────────────────────────────────────────────────
NIVEL_MAP = {
    "DEBUG":    logging.DEBUG,
    "INFO":     logging.INFO,
    "WARNING":  logging.WARNING,
    "ERROR":    logging.ERROR,
    "CRITICAL": logging.CRITICAL,
}


# ─── Handler SQLite ────────────────────────────────────────────────────────────

class DBLogHandler(logging.Handler):
    """
    Handler de logging do Python que persiste cada registro na tabela
    `system_logs` do SQLite. Thread-safe via Lock interno.
    """

    def __init__(self, db_path: str = DB_PATH):
        super().__init__()
        self._db_path = db_path
        self._lock = threading.Lock()
        self._init_table()

    def _get_conn(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self._db_path, check_same_thread=False)
        conn.execute("PRAGMA journal_mode=WAL")
        return conn

    def _init_table(self) -> None:
        """Cria a tabela de logs se não existir."""
        conn = self._get_conn()
        try:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS system_logs (
                    id        INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp DATETIME NOT NULL,
                    level     TEXT NOT NULL,
                    source    TEXT NOT NULL,
                    message   TEXT NOT NULL,
                    extra     TEXT
                )
            """)
            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_logs_ts
                ON system_logs (timestamp DESC)
            """)
            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_logs_level
                ON system_logs (level)
            """)
            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_logs_source
                ON system_logs (source)
            """)
            conn.commit()
        finally:
            conn.close()

    def emit(self, record: logging.LogRecord) -> None:
        """Persiste o log record no banco."""
        # Evita recursão se o próprio db.py gerar um log
        if record.name in ("root",):
            return

        try:
            msg = self.format(record)
            ts  = datetime.fromtimestamp(record.created).strftime("%Y-%m-%d %H:%M:%S")

            with self._lock:
                conn = self._get_conn()
                try:
                    conn.execute(
                        """
                        INSERT INTO system_logs (timestamp, level, source, message)
                        VALUES (?, ?, ?, ?)
                        """,
                        (ts, record.levelname, record.name, record.getMessage()),
                    )
                    conn.commit()
                finally:
                    conn.close()
        except Exception:
            # Silencia erros do handler para não travar a aplicação
            self.handleError(record)

    def purge_old(self, keep_days: int = 7) -> int:
        """Remove logs mais velhos que `keep_days` dias. Retorna qtd deletada."""
        cutoff = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        conn = self._get_conn()
        try:
            cur = conn.execute(
                "DELETE FROM system_logs WHERE timestamp < datetime(?, ?)",
                (cutoff, f"-{keep_days} days"),
            )
            conn.commit()
            return cur.rowcount
        finally:
            conn.close()


# ─── Instância global do handler ───────────────────────────────────────────────

_db_handler: Optional[DBLogHandler] = None
_initialized = False


def init_logging(
    db_path: str = DB_PATH,
    level: int = logging.INFO,
    console: bool = True,
) -> DBLogHandler:
    """
    Inicializa o sistema de logs unificado.

    Deve ser chamado UMA vez no startup de cada processo (api.py, collector.py, ws_server.py).
    Configura o root logger para usar o DBLogHandler + StreamHandler.

    Args:
        db_path:  Caminho do banco SQLite.
        level:    Nível mínimo de logging (padrão: INFO).
        console:  Se True, também imprime no terminal.

    Returns:
        Instância do DBLogHandler para uso direto se necessário.
    """
    global _db_handler, _initialized
    if _initialized:
        return _db_handler

    handler = DBLogHandler(db_path=db_path)
    handler.setLevel(level)

    fmt = logging.Formatter(
        "%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )
    handler.setFormatter(fmt)

    root = logging.getLogger()
    root.setLevel(level)

    # Remove handlers existentes para evitar duplicação
    root.handlers.clear()

    # Handler do banco
    root.addHandler(handler)

    # Handler do console (opcional)
    if console:
        stream_handler = logging.StreamHandler()
        stream_handler.setLevel(level)
        stream_handler.setFormatter(fmt)
        root.addHandler(stream_handler)

    # Silencia libs muito verbosas
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
    logging.getLogger("websockets").setLevel(logging.WARNING)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)

    _db_handler = handler
    _initialized = True
    return handler


# ─── Consultas ao banco ────────────────────────────────────────────────────────

def obter_logs(
    nivel: Optional[str] = None,
    source: Optional[str] = None,
    limite: int = 200,
    desde: Optional[str] = None,
    ate: Optional[str] = None,
    busca: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    Retorna logs do banco com filtros opcionais.

    Args:
        nivel:   Nível mínimo (DEBUG, INFO, WARNING, ERROR, CRITICAL).
        source:  Filtrar por nome do módulo (ex: 'collector', 'api').
        limite:  Máximo de registros (1–1000).
        desde:   Timestamp inicial (ISO 8601).
        ate:     Timestamp final (ISO 8601).
        busca:   Substring para buscar na mensagem.
    """
    query = "SELECT * FROM system_logs WHERE 1=1"
    params: list = []

    if nivel:
        nivel_upper = nivel.upper()
        nivel_int = NIVEL_MAP.get(nivel_upper, logging.INFO)
        niveis_acima = [k for k, v in NIVEL_MAP.items() if v >= nivel_int]
        placeholders = ",".join("?" * len(niveis_acima))
        query += f" AND level IN ({placeholders})"
        params.extend(niveis_acima)

    if source:
        query += " AND source LIKE ?"
        params.append(f"%{source}%")

    if desde:
        query += " AND timestamp >= ?"
        params.append(desde.replace("T", " "))

    if ate:
        query += " AND timestamp <= ?"
        params.append(ate.replace("T", " "))

    if busca:
        query += " AND message LIKE ?"
        params.append(f"%{busca}%")

    query += " ORDER BY timestamp DESC LIMIT ?"
    params.append(max(1, min(limite, 1000)))

    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    try:
        rows = conn.execute(query, params).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def contar_logs_por_nivel() -> Dict[str, int]:
    """Retorna contagem de logs agrupados por nível (últimas 24h)."""
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    try:
        rows = conn.execute(
            """
            SELECT level, COUNT(*) as count
            FROM system_logs
            WHERE timestamp >= datetime('now', '-24 hours')
            GROUP BY level
            """
        ).fetchall()
        return {row["level"]: row["count"] for row in rows}
    finally:
        conn.close()


def contar_logs_por_source() -> Dict[str, int]:
    """Retorna contagem de logs agrupados por source (últimas 24h)."""
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    try:
        rows = conn.execute(
            """
            SELECT source, COUNT(*) as count
            FROM system_logs
            WHERE timestamp >= datetime('now', '-24 hours')
            GROUP BY source
            ORDER BY count DESC
            """
        ).fetchall()
        return {row["source"]: row["count"] for row in rows}
    finally:
        conn.close()


def limpar_logs(keep_days: int = 7) -> int:
    """Remove logs mais antigos que keep_days dias. Retorna qtd deletada."""
    global _db_handler
    if _db_handler:
        return _db_handler.purge_old(keep_days)
    return 0


def obter_sources_disponiveis() -> List[str]:
    """Retorna lista de sources (módulos) únicos presentes no banco."""
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    try:
        rows = conn.execute(
            "SELECT DISTINCT source FROM system_logs ORDER BY source"
        ).fetchall()
        return [row["source"] for row in rows]
    finally:
        conn.close()
