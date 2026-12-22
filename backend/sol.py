"""
sol.py — Nascer e pôr do sol calculados aqui mesmo, sem depender de internet.

Usa a fórmula da NOAA com a posição do config.py (erro de poucos minutos). Dela saem dois períodos:
  - janela:     nascer - margem até pôr + margem; o inversor pode estar acordado, então o coletor insiste.
  - sol firme:  nascer + 60 min até pôr - 45 min; a usina tem de estar gerando, então o silêncio é problema.
"""

import math
from datetime import date, datetime, timedelta, timezone
from typing import Optional, Tuple

import config

FIRME_APOS_NASCER = timedelta(minutes=60)
FIRME_ANTES_DO_POR = timedelta(minutes=45)

Periodo = Tuple[datetime, datetime]


def _local(utc: datetime) -> datetime:
    """Hora do relógio do servidor (variável TZ), sem o fuso junto, como no resto do sistema."""
    return utc.astimezone().replace(tzinfo=None)


def horarios(dia: Optional[date] = None) -> Periodo:
    """(nascer, pôr) do dia, no horário local. Padrão: hoje."""
    dia = dia or datetime.now().date()
    lat, lon = math.radians(config.LATITUDE), config.LONGITUDE
    g = 2 * math.pi / 365 * (dia.timetuple().tm_yday - 0.5)  # posição no ano, ao meio-dia
    # Diferença entre o relógio e o sol (min) e inclinação do sol (rad)
    equacao = 229.18 * (0.000075 + 0.001868 * math.cos(g) - 0.032077 * math.sin(g)
                        - 0.014615 * math.cos(2 * g) - 0.040849 * math.sin(2 * g))
    decl = (0.006918 - 0.399912 * math.cos(g) + 0.070257 * math.sin(g) - 0.006758 * math.cos(2 * g)
            + 0.000907 * math.sin(2 * g) - 0.002697 * math.cos(3 * g) + 0.00148 * math.sin(3 * g))
    # 90,833° = borda do sol no horizonte, já com o desvio da atmosfera
    cos_h = math.cos(math.radians(90.833)) / (math.cos(lat) * math.cos(decl)) - math.tan(lat) * math.tan(decl)
    meio_dia = math.degrees(math.acos(max(-1.0, min(1.0, cos_h))))  # metade do dia, em graus
    zero = datetime(dia.year, dia.month, dia.day, tzinfo=timezone.utc)
    centro = 720 - 4 * lon - equacao
    return (_local(zero + timedelta(minutes=centro - 4 * meio_dia)),
            _local(zero + timedelta(minutes=centro + 4 * meio_dia)))


def janela(dia: Optional[date] = None) -> Periodo:
    nascer, por = horarios(dia)
    margem = timedelta(minutes=config.MARGEM_SOLAR_MIN)
    return nascer - margem, por + margem


def firme(dia: Optional[date] = None) -> Periodo:
    nascer, por = horarios(dia)
    return nascer + FIRME_APOS_NASCER, por - FIRME_ANTES_DO_POR


def esta_firme(agora: Optional[datetime] = None) -> bool:
    agora = agora or datetime.now()
    das, ate = firme(agora.date())
    return das <= agora < ate


def teve_sol_firme(inicio: datetime, fim: datetime, minutos: int) -> bool:
    """Diz se, entre as duas horas, houve pelo menos esses minutos de sol firme."""
    total, dia = timedelta(), inicio.date()
    while dia <= fim.date() and total < timedelta(minutes=minutos):
        das, ate = firme(dia)
        total += max(min(ate, fim) - max(das, inicio), timedelta())
        dia += timedelta(days=1)
    return total >= timedelta(minutes=minutos)
