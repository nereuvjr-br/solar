"""O sol calculado em casa contra horários publicados (até 3 minutos de diferença)."""

from datetime import date, datetime, timedelta, timezone

import pytest

import config
import sol


@pytest.mark.parametrize("lat, lon, fuso, dia, nascer, por", [
    (51.5, 0.0, 0, date(2026, 6, 21), "03:43", "20:21"),      # Londres
    (51.5, 0.0, 0, date(2026, 12, 21), "08:04", "15:53"),
    (-23.5, -46.6, -3, date(2026, 6, 21), "06:47", "17:28"),  # São Paulo
    (-23.5, -46.6, -3, date(2026, 12, 21), "05:17", "18:52"),
    (0.0, 0.0, 0, date(2026, 3, 20), "06:04", "18:11"),
])
def test_horarios(monkeypatch, lat, lon, fuso, dia, nascer, por):
    monkeypatch.setattr(config, "LATITUDE", lat)
    monkeypatch.setattr(config, "LONGITUDE", lon)
    monkeypatch.setattr(sol, "_local", lambda u: u.astimezone(timezone(timedelta(hours=fuso))).replace(tzinfo=None))
    for calculado, certo in zip(sol.horarios(dia), (nascer, por)):
        esperado = datetime.combine(dia, datetime.strptime(certo, "%H:%M").time())
        assert abs(calculado - esperado) <= timedelta(minutes=3), calculado


def test_sol_firme(mundo):
    dia = date(2026, 12, 21)
    (nascer, por), (das, ate) = mundo.sol.horarios(dia), mundo.sol.firme(dia)
    assert (das - nascer, por - ate) == (timedelta(minutes=60), timedelta(minutes=45))
    assert mundo.sol.esta_firme(das) and not mundo.sol.esta_firme(ate)
    assert not mundo.sol.esta_firme(das - timedelta(seconds=1))


def test_teve_sol_firme(mundo):
    d = lambda h, dia=21: datetime(2026, 12, dia, h)
    assert mundo.sol.teve_sol_firme(d(9), d(10), 15)
    assert not mundo.sol.teve_sol_firme(d(18), d(5, 22), 15)       # uma noite inteira
    assert not mundo.sol.teve_sol_firme(d(10), d(10) + timedelta(minutes=14), 15)
    assert mundo.sol.teve_sol_firme(d(18, 1), d(5, 21), 15)        # vários dias


def test_sem_nascer_nem_por(monkeypatch):
    """Perto do polo não há nascer nem pôr em parte do ano: não pode dar erro."""
    monkeypatch.setattr(config, "LATITUDE", 89.0)
    for dia in (date(2026, 6, 21), date(2026, 12, 21)):
        nascer, por = sol.horarios(dia)
        assert nascer <= por
