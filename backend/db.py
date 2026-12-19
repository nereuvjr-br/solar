"""
db.py — Camada de acesso ao banco de dados SQLite.

Schema: tabela `telemetria_solar` com cobertura completa de:
  - Entrada DC (PV1 e PV2: tensão, corrente, potência calculada)
  - Saída AC trifásica (L1, L2, L3: tensão e corrente)
  - Acumuladores (energia do dia, energia total histórica)
  - Saúde (temperatura, status code, fator de potência, frequência)

Usa WAL mode para suportar leitura (API) e escrita (Collector) simultâneas.
"""

import sqlite3
import logging
from datetime import datetime, date
from typing import Optional, List, Dict, Any

from config import DB_PATH

logger = logging.getLogger(__name__)

# Mapeamento de status_code para descrição legível
STATUS_DESCRICAO: Dict[int, str] = {
    0: "Standby",
    1: "Checking",
    2: "Online",
    3: "Fault",
    4: "Updating",
    5: "Fault",
}


# ─── Conexão ──────────────────────────────────────────────────────────────────

def get_connection() -> sqlite3.Connection:
    """Retorna uma conexão SQLite com row_factory configurado."""
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")   # Leitura e escrita simultâneas
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


# ─── Inicialização do schema ──────────────────────────────────────────────────

def init_db() -> None:
    """
    Cria a tabela `telemetria_solar` e o índice de timestamp.
    Operação idempotente — seguro chamar múltiplas vezes.
    """
    conn = get_connection()
    try:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS telemetria_solar (
                id             INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp      DATETIME NOT NULL,

                -- DC entrada (Strings PV) ────────────────────────────────────
                v_pv1          REAL,    -- Tensão String 1 (V)
                i_pv1          REAL,    -- Corrente String 1 (A)
                p_pv1          INTEGER, -- Potência String 1 (W, calculada)
                v_pv2          REAL,    -- Tensão String 2 (V)
                i_pv2          REAL,    -- Corrente String 2 (A)
                p_pv2          INTEGER, -- Potência String 2 (W, calculada)

                -- Saída AC trifásica ─────────────────────────────────────────
                v_l1           REAL,    -- Tensão fase L1 (V)
                v_l2           REAL,    -- Tensão fase L2 (V)
                v_l3           REAL,    -- Tensão fase L3 (V)
                i_l1           REAL,    -- Corrente fase L1 (A)
                i_l2           REAL,    -- Corrente fase L2 (A)
                i_l3           REAL,    -- Corrente fase L3 (A)
                f_grid         REAL,    -- Frequência da rede (Hz)
                p_ativa_total  INTEGER, -- Potência ativa total de saída (W)
                fator_potencia REAL,    -- Fator de potência

                -- Acumuladores ───────────────────────────────────────────────
                e_dia          REAL,    -- Geração acumulada no dia (kWh)
                e_total        REAL,    -- Geração total histórica (kWh)

                -- Saúde / Status ─────────────────────────────────────────────
                temp_inversor  REAL,    -- Temperatura interna (°C)
                status_code    INTEGER  -- 0=Standby 1=Gerando 5=Falha
            )
        """)
        conn.execute("""
            CREATE INDEX IF NOT EXISTS idx_ts
            ON telemetria_solar (timestamp)
        """)

        # Tabela para persistir as configurações do sistema
        conn.execute("""
            CREATE TABLE IF NOT EXISTS configuracoes (
                chave TEXT PRIMARY KEY,
                valor TEXT NOT NULL
            )
        """)

        # Tabela de alertas do sistema
        conn.execute("""
            CREATE TABLE IF NOT EXISTS alertas (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp   DATETIME NOT NULL,
                alert_id    TEXT NOT NULL,
                severity    TEXT NOT NULL,
                title       TEXT NOT NULL,
                message     TEXT NOT NULL,
                resolved    INTEGER NOT NULL DEFAULT 0,
                resolved_at DATETIME,
                lido        INTEGER NOT NULL DEFAULT 0,
                lido_at     DATETIME
            )
        """)
        conn.execute("""
            CREATE INDEX IF NOT EXISTS idx_alertas_ts
            ON alertas (timestamp DESC)
        """)
        conn.commit()
        logger.info("Schema inicializado em: %s", DB_PATH)
    finally:
        conn.close()


# ─── Configurações ────────────────────────────────────────────────────────────

def salvar_config(chave: str, valor: Any) -> None:
    """Salva ou atualiza uma configuração no banco de dados."""
    conn = get_connection()
    try:
        conn.execute(
            "INSERT OR REPLACE INTO configuracoes (chave, valor) VALUES (?, ?)",
            (chave, str(valor))
        )
        conn.commit()
    finally:
        conn.close()


def obter_configs() -> Dict[str, str]:
    """Retorna todas as configurações salvas no banco."""
    conn = get_connection()
    try:
        cursor = conn.execute("SELECT chave, valor FROM configuracoes")
        return {row["chave"]: row["valor"] for row in cursor.fetchall()}
    finally:
        conn.close()


# ─── Escrita ──────────────────────────────────────────────────────────────────

def inserir_telemetria(dados: Dict[str, Any]) -> None:
    """
    Insere um registro completo de telemetria.

    `dados` deve conter todas as chaves do schema (exceto id/timestamp).
    O timestamp é gerado automaticamente com a hora local no momento da chamada.
    """
    agora = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    conn = get_connection()
    try:
        conn.execute(
            """
            INSERT INTO telemetria_solar (
                timestamp,
                v_pv1, i_pv1, p_pv1,
                v_pv2, i_pv2, p_pv2,
                v_l1, v_l2, v_l3,
                i_l1, i_l2, i_l3,
                f_grid, p_ativa_total, fator_potencia,
                e_dia, e_total,
                temp_inversor, status_code
            ) VALUES (
                ?,
                ?, ?, ?,
                ?, ?, ?,
                ?, ?, ?,
                ?, ?, ?,
                ?, ?, ?,
                ?, ?,
                ?, ?
            )
            """,
            (
                agora,
                dados["v_pv1"], dados["i_pv1"], dados["p_pv1"],
                dados["v_pv2"], dados["i_pv2"], dados["p_pv2"],
                dados["v_l1"],  dados["v_l2"],  dados["v_l3"],
                dados["i_l1"],  dados["i_l2"],  dados["i_l3"],
                dados["f_grid"], dados["p_ativa_total"], dados["fator_potencia"],
                dados["e_dia"], dados["e_total"],
                dados["temp_inversor"], dados["status_code"],
            ),
        )
        conn.commit()
        logger.debug(
            "[✓] %s | PV %.0fW+%.0fW | AC %dW | %.2fkWh | %.1f°C | status=%d",
            agora,
            dados["p_pv1"], dados["p_pv2"],
            dados["p_ativa_total"],
            dados["e_dia"],
            dados["temp_inversor"],
            dados["status_code"],
        )
    finally:
        conn.close()


# ─── Leitura ──────────────────────────────────────────────────────────────────

def obter_ultimo_registro() -> Optional[Dict[str, Any]]:
    """Retorna o registro mais recente, ou None se o banco estiver vazio."""
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT * FROM telemetria_solar ORDER BY timestamp DESC LIMIT 1"
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def obter_historico(
    data_inicio: Optional[str] = None,
    data_fim: Optional[str] = None,
    limite: int = 1000,
    pontos: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """
    Retorna registros filtrados por período.

    Parâmetros:
        data_inicio: 'YYYY-MM-DD' ou 'YYYY-MM-DD HH:MM:SS' (inclusive)
        data_fim:    'YYYY-MM-DD' ou 'YYYY-MM-DD HH:MM:SS' (inclusive)
        limite:      máximo de registros (1–10 000)
        pontos:      se informado, cobre o período inteiro com cerca desta
                     quantidade de leituras, espaçadas por igual
    """
    query = "SELECT * FROM telemetria_solar WHERE 1=1"
    params: list = []

    if data_inicio:
        query += " AND timestamp >= ?"
        params.append(data_inicio)
    if data_fim:
        query += " AND timestamp <= ?"
        params.append(data_fim)

    if pontos:
        conn = get_connection()
        try:
            total = conn.execute(query.replace("SELECT *", "SELECT COUNT(*)", 1), params).fetchone()[0]
            passo = max(-(-total // pontos), 1)
            rows = conn.execute(query + " AND id % ? = 0 ORDER BY timestamp", [*params, passo]).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()

    # Pega as leituras mais recentes do período e devolve em ordem cronológica
    query += " ORDER BY timestamp DESC LIMIT ?"
    params.append(limite)

    conn = get_connection()
    try:
        rows = conn.execute(query, params).fetchall()
        return [dict(r) for r in reversed(rows)]
    finally:
        conn.close()


def obter_resumo_dia(dia: Optional[str] = None) -> Dict[str, Any]:
    """
    Retorna o resumo de produção de um dia específico.

    Parâmetros:
        dia: 'YYYY-MM-DD' — padrão: hoje
    """
    dia_str = dia or date.today().isoformat()
    conn = get_connection()
    try:
        row = conn.execute(
            """
            SELECT
                COUNT(*)               AS total_leituras,
                MAX(e_dia)             AS kwh_dia,
                MAX(p_ativa_total)     AS pico_potencia_w,
                MAX(temp_inversor)     AS temp_maxima_c,
                MIN(timestamp)         AS primeira_leitura,
                MAX(timestamp)         AS ultima_leitura
            FROM telemetria_solar
            WHERE DATE(timestamp) = ?
            """,
            (dia_str,),
        ).fetchone()
        return dict(row) if row else {}
    finally:
        conn.close()


# ─── Alertas ──────────────────────────────────────────────────────────────────

def inserir_alerta(
    alert_id: str,
    severity: str,
    title: str,
    message: str,
) -> int:
    """Registra um novo alerta no banco. Retorna o id gerado."""
    agora = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    conn = get_connection()
    try:
        cur = conn.execute(
            """
            INSERT INTO alertas (timestamp, alert_id, severity, title, message)
            VALUES (?, ?, ?, ?, ?)
            """,
            (agora, alert_id, severity, title, message),
        )
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def resolver_alerta(alert_id: str) -> None:
    """Marca como resolvido o alerta ativo mais recente do tipo alert_id."""
    agora = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    conn = get_connection()
    try:
        conn.execute(
            """
            UPDATE alertas SET resolved = 1, resolved_at = ?
            WHERE alert_id = ? AND resolved = 0
            """,
            (agora, alert_id),
        )
        conn.commit()
    finally:
        conn.close()


def obter_alertas(
    apenas_nao_lidos: bool = False,
    apenas_ativos: bool = False,
    limite: int = 100,
) -> List[Dict[str, Any]]:
    """Retorna alertas ordenados do mais recente ao mais antigo."""
    query = "SELECT * FROM alertas WHERE 1=1"
    params: list = []
    if apenas_nao_lidos:
        query += " AND lido = 0"
    if apenas_ativos:
        query += " AND resolved = 0"
    query += " ORDER BY timestamp DESC LIMIT ?"
    params.append(limite)
    conn = get_connection()
    try:
        rows = conn.execute(query, params).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def marcar_lido(alert_ids: List[int]) -> int:
    """Marca alertas como lidos pelo id do registro. Retorna qtd atualizada."""
    if not alert_ids:
        return 0
    agora = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    placeholders = ",".join("?" * len(alert_ids))
    conn = get_connection()
    try:
        cur = conn.execute(
            f"UPDATE alertas SET lido = 1, lido_at = ? WHERE id IN ({placeholders}) AND lido = 0",
            [agora, *alert_ids],
        )
        conn.commit()
        return cur.rowcount
    finally:
        conn.close()


def marcar_todos_lidos() -> int:
    """Marca todos os alertas não lidos como lidos."""
    agora = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    conn = get_connection()
    try:
        cur = conn.execute(
            "UPDATE alertas SET lido = 1, lido_at = ? WHERE lido = 0",
            (agora,),
        )
        conn.commit()
        return cur.rowcount
    finally:
        conn.close()


def contar_nao_lidos() -> int:
    """Retorna o total de alertas não lidos."""
    conn = get_connection()
    try:
        row = conn.execute("SELECT COUNT(*) FROM alertas WHERE lido = 0").fetchone()
        return row[0] if row else 0
    finally:
        conn.close()
