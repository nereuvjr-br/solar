"""
Preparação dos testes: banco temporário, nada de internet e um "mundo de mentira"
(relógio, inversor e Telegram falsos) em volta do coletor de verdade.

Rodar, na pasta backend:  python -m pytest
"""

import math
import os
import queue
import sqlite3
import sys
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

os.environ.update(
    DB_PATH=str(Path(tempfile.mkdtemp(prefix="solar-teste-")) / "sessao.db"),
    TELEGRAM_ENABLED="false", WS_ENABLED="false", VIGIA_ENABLED="false",
)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.dont_write_bytecode = True

import pytest  # noqa: E402

DESLIGADO, MUDO = "desligado", "mudo"  # não aceita conexão / aceita e não responde


class Fim(BaseException):
    """Sai do laço infinito do coletor quando o relógio de mentira chega ao fim."""


class Relogio:
    """Faz o papel do módulo time e do datetime.now(). O tempo só anda quando alguém dorme (e, como na vida real, passa um pouco)."""

    def __init__(self, inicio: datetime, fim: datetime | None = None):
        self.inicio, self.passou, self.fim = inicio, 0.0, fim

    @property
    def agora(self) -> datetime:
        return self.inicio + timedelta(seconds=self.passou)

    def monotonic(self) -> float:
        return self.passou

    def time(self) -> float:
        return self.agora.replace(tzinfo=timezone.utc).timestamp()

    def sleep(self, segundos: float) -> None:
        assert segundos > 0
        self.passou += segundos + 0.02
        if self.fim and self.agora >= self.fim:
            raise Fim

    def datetime(self):
        relogio = self

        class Agora(datetime):
            @classmethod
            def now(cls, tz=None):
                return relogio.agora
        return Agora


def registros(v_pv1=380.0, i_pv1=20.0, v_pv2=0.0, i_pv2=0.0, v_l1=225.0, f_grid=60.0, p=7000, status=2, temp=50.0, e_dia=20.0):
    """O conteúdo dos registradores do inversor para estas medidas."""
    return {
        59: status, 60: round(e_dia * 10), 63: 10000, 73: round(v_l1 * 10), 76: round(p / max(v_l1, 1) * 10),
        79: round(f_grid * 100), 84: (p * 10) & 0xFFFF, 85: (p * 10) >> 16, 90: round(temp * 10) + 1000,
        109: round(v_pv1 * 10), 110: round(i_pv1 * 10), 111: round(v_pv2 * 10), 112: round(i_pv2 * 10),
    }


class Mundo:
    """`cenario(agora)` diz o que o inversor faz: um dict de medidas, DESLIGADO, MUDO ou uma exceção."""

    def __init__(self, monkeypatch, db_path: Path):
        import collector
        import config
        import db
        import sol
        import telegram_notifier as tg
        self.mp, self.collector, self.config, self.db, self.sol, self.tg = monkeypatch, collector, config, db, sol, tg
        self.enviadas: list[str] = []
        self.tentativas: list[datetime] = []
        self.ao_vivo: list[dict] = []
        self.logs: list[str] = []

        monkeypatch.setattr(db, "DB_PATH", str(db_path))
        conectar = db.get_connection

        def rapido():
            conn = conectar()
            conn.execute("PRAGMA synchronous = OFF")
            return conn
        monkeypatch.setattr(db, "get_connection", rapido)
        # Um lugar qualquer do Nordeste, no horário de Brasília, seja qual for o fuso do computador
        monkeypatch.setattr(config, "LATITUDE", -8.0)
        monkeypatch.setattr(config, "LONGITUDE", -35.0)
        monkeypatch.setattr(sol, "_local", lambda u: u.astimezone(timezone(timedelta(hours=-3))).replace(tzinfo=None))
        monkeypatch.setattr(collector.ws_client, "run", lambda: None)
        monkeypatch.setattr(collector.ws_client, "enqueue", self.ao_vivo.append)
        monkeypatch.setattr(collector.logger, "handle", lambda r: self.logs.append(r.getMessage()))
        self.acertar(datetime(2026, 12, 21, 10))
        self.novo_processo()
        db.init_db()
        self._aberta = rapido()  # com uma conexão sempre aberta, fechar as outras fica bem mais rápido

    def com_telegram(self, caiu=lambda agora: False):
        """`caiu(agora)` diz quando o Telegram está fora do ar."""
        class Resposta:
            status_code, text = 200, ""

            def json(self):
                return {"result": {"message_id": 1}}

        def post(url, json, timeout):
            self.tentativas.append(self.relogio.agora)
            if caiu(self.relogio.agora):
                raise ConnectionError("sem internet")
            if url.endswith("/sendMessage"):
                self.enviadas.append(json["text"])
            return Resposta()
        self.mp.setattr(self.tg, "_requests", type("R", (), {"post": staticmethod(post)}))
        for chave, valor in (("ENABLED", True), ("BOT_TOKEN", "teste"), ("CHAT_ID", "teste")):
            self.mp.setattr(self.config, f"TELEGRAM_{chave}", valor)
        return self

    def acertar(self, de: datetime, ate: datetime | None = None) -> Relogio:
        self.relogio = Relogio(de, ate)
        for modulo in (self.collector, self.db, self.tg, self.sol, sys.modules.get("api")):
            if modulo:
                self.mp.setattr(modulo, "datetime", self.relogio.datetime())
        for modulo in (self.collector, self.tg):
            self.mp.setattr(modulo, "time", self.relogio)
        return self.relogio

    def novo_processo(self):
        """O Telegram guarda estado na memória; ao reiniciar, só vale o que está no banco."""
        self.mp.setattr(self.tg, "_last_sent", self.tg._load_last_sent())
        self.mp.setattr(self.tg, "_active_alerts", self.tg._load_active())
        self.mp.setattr(self.tg, "_sent_severity", {})
        self.mp.setattr(self.tg, "_message_ids", [])
        self.mp.setattr(self.tg, "_voltas", {})
        self.mp.setattr(self.tg, "_tentar_volta_em", 0.0)

    def rodar(self, de: datetime, ate: datetime, cenario) -> None:
        """Um processo novo do coletor, das `de` até `ate`."""
        from pysolarmanv5.pysolarmanv5 import NoSocketAvailableError
        relogio = self.acertar(de, ate)
        self.novo_processo()

        class Inversor:
            def __init__(self, **_):
                if cenario(relogio.agora) == DESLIGADO:
                    relogio.sleep(3)
                    raise NoSocketAvailableError("No socket available")

            def read_holding_registers(self, register_addr, quantity):
                r = cenario(relogio.agora)
                if r == DESLIGADO:
                    raise NoSocketAvailableError("Connection closed on read")
                if r == MUDO:
                    relogio.sleep(15)
                    raise queue.Empty()
                if isinstance(r, Exception):
                    raise r
                valores = registros(**r)
                return [valores.get(x, 0) for x in range(register_addr, register_addr + quantity)]

            def disconnect(self):
                pass

        self.mp.setattr(self.collector, "PySolarmanV5", Inversor)
        with pytest.raises(Fim):
            self.collector.run()

    def passo(self, segundos: int):
        """Leituras mais espaçadas, para as simulações de um dia inteiro não demorarem."""
        self.mp.setattr(self.config, "INTERVALO_NORMAL_S", segundos)
        self.mp.setattr(self.config, "INTERVALO_BANCO_S", segundos)
        return self

    def alertas(self, alert_id: str | None = None) -> list[dict]:
        conn = sqlite3.connect(self.db.DB_PATH)
        conn.row_factory = sqlite3.Row
        try:
            linhas = [dict(r) for r in conn.execute("SELECT * FROM alertas ORDER BY id")]
        finally:
            conn.close()
        return [a for a in linhas if alert_id in (None, a["alert_id"])]

    def dia_de_sol(self, agora: datetime, nuvem: float = 1.0):
        """Um dia comum: acorda perto do nascer, segue a curva do sol e dorme 35 min depois do pôr."""
        nascer, por = self.sol.horarios(agora.date())
        if not nascer - timedelta(minutes=5) <= agora < por + timedelta(minutes=35):
            return DESLIGADO
        parte = max(0.0, min(1.0, (agora - nascer) / (por - nascer)))
        p = int(9000 * math.sin(math.pi * parte) ** 1.2 * nuvem)
        return {"p": p, "i_pv1": p / 380, "status": 2 if p > 0 else 1, "temp": 28 + p / 300}


@pytest.fixture
def mundo(monkeypatch, tmp_path):
    return Mundo(monkeypatch, tmp_path / "teste.db")


def hora(h: int, m: int = 0, dia: int = 21) -> datetime:
    return datetime(2026, 12, dia, h, m)


def quando(texto: str) -> datetime:
    return datetime.strptime(texto, "%Y-%m-%d %H:%M:%S")


HOJE = date(2026, 12, 21)
