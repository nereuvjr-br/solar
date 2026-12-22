"""
usina.py — Desempenho da usina: gerado x previsto em projeto e diagnóstico.

O previsto é linear (kWh/dia do projeto), sem ajuste de estação do ano.
"""

from datetime import date, datetime, timedelta
from typing import Any, Dict, List

import config
import db

DIAS_MES = 30  # mesma base do projeto: 44,57 kWh/dia = 1.337 kWh/mês


def diario(dias: int = 90) -> List[Dict[str, Any]]:
    """Um registro por dia, do mais antigo ao mais recente."""
    inicio = (date.today() - timedelta(days=dias - 1)).isoformat()
    conn = db.get_connection()
    try:
        return [dict(r) for r in conn.execute(
            """
            SELECT date(timestamp)       AS dia,
                   MAX(e_dia)            AS kwh,
                   MAX(p_ativa_total)    AS pico_ac_w,
                   MAX(p_pv1 + p_pv2)    AS pico_dc_w,
                   MAX(temp_inversor)    AS temp_max_c,
                   MAX(MAX(i_pv1, i_pv2)) AS i_mppt_max_a,
                   MIN(timestamp)        AS primeira_leitura,
                   COUNT(*)              AS leituras
            FROM telemetria_solar
            WHERE timestamp >= ?
            GROUP BY date(timestamp)
            ORDER BY dia
            """, (inicio,))]
    finally:
        conn.close()


def _entradas_mppt(conn) -> Dict[str, Any]:
    """Tensão máxima de cada entrada nas últimas 72 h, com sol."""
    desde = (datetime.now() - timedelta(hours=72)).strftime("%Y-%m-%d %H:%M:%S")
    r = conn.execute(
        """
        SELECT COUNT(*) AS n, MAX(v_pv1) AS v1, MAX(v_pv2) AS v2,
               MAX(i_pv1) AS i1, MAX(i_pv2) AS i2
        FROM telemetria_solar
        WHERE timestamp >= ? AND p_pv1 + p_pv2 > 500
        """, (desde,)).fetchone()
    if not r["n"]:
        return {"amostras": 0, "vazia": None, "i_max_a": None}
    vazia = 2 if r["v2"] < 50 <= r["v1"] else 1 if r["v1"] < 50 <= r["v2"] else None
    return {"amostras": r["n"], "vazia": vazia, "i_max_a": max(r["i1"], r["i2"])}


def desempenho() -> Dict[str, Any]:
    hoje = date.today()
    inicio = date.fromisoformat(config.SYSTEM_START_DATE)
    previsto_dia = config.USINA_KWH_DIA
    conn = db.get_connection()
    try:
        ultimo = conn.execute(
            "SELECT e_total, e_dia, timestamp FROM telemetria_solar "
            "WHERE e_total > 0 ORDER BY timestamp DESC LIMIT 1").fetchone()
        mes = conn.execute(
            "SELECT COUNT(*) AS dias, SUM(kwh) AS kwh, MIN(dia) AS desde FROM ("
            "  SELECT date(timestamp) AS dia, MAX(e_dia) AS kwh FROM telemetria_solar"
            "  WHERE timestamp >= ? GROUP BY date(timestamp))",
            (hoje.replace(day=1).isoformat(),)).fetchone()
        entradas = _entradas_mppt(conn)
    finally:
        conn.close()

    saida: Dict[str, Any] = {
        "placas": config.USINA_PLACAS,
        "placa_wp": config.USINA_PLACA_WP,
        "kwp": round(config.USINA_PLACAS * config.USINA_PLACA_WP / 1000, 3),
        "inversor_w": config.USINA_INVERSOR_W,
        "inversor_max_w": config.USINA_INVERSOR_MAX_W,
        "i_max_mppt_a": config.USINA_I_MAX_MPPT_A,
        "entrada_max_w": config.USINA_ENTRADA_MAX_W,
        "placas_max": config.USINA_ENTRADA_MAX_W // config.USINA_PLACA_WP,
        "ganho_ligacao_pct": config.USINA_GANHO_LIGACAO_PCT,
        "inicio": inicio.isoformat(),
        "dias": max((hoje - inicio).days, 1),
        "previsto_dia_kwh": previsto_dia,
        "previsto_mes_kwh": round(previsto_dia * DIAS_MES),
        "entradas": entradas,
        "mes": {
            "kwh": round(mes["kwh"] or 0, 1),
            "dias_medidos": mes["dias"],
            "desde": mes["desde"],
            "previsto_kwh": round(previsto_dia * mes["dias"], 1),
        },
        "e_total_kwh": None, "previsto_total_kwh": None,
        "desempenho_pct": None, "perda_total_kwh": None,
        "media_mes_kwh": None, "perda_mes_kwh": None,
    }
    if ultimo:
        # Só dias completos: tira o que foi gerado no dia da última leitura
        dia_leitura = date.fromisoformat(ultimo["timestamp"][:10])
        dias = max((dia_leitura - inicio).days, 1)
        gerado = ultimo["e_total"] - (ultimo["e_dia"] or 0)
        previsto = previsto_dia * dias
        media = gerado / dias * DIAS_MES
        saida.update({
            "e_total_kwh": ultimo["e_total"],
            "previsto_total_kwh": round(previsto),
            "desempenho_pct": round(gerado / previsto * 100, 1),
            "perda_total_kwh": round(previsto - gerado),
            "media_mes_kwh": round(media),
            "perda_mes_kwh": round(previsto_dia * DIAS_MES - media),
        })
    return saida
