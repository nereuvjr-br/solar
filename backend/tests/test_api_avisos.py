"""As rotas de avisos e de sol, e o vigia que a API roda para perceber que o coletor parou."""

import sqlite3
import time
from collections import namedtuple
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from conftest import DESLIGADO, HOJE, Fim, hora, quando


@pytest.fixture
def api(mundo):
    import api
    import usuarios
    usuarios.init_schema()
    mundo.acertar(hora(10))
    return api


@pytest.fixture
def cliente(api, mundo):
    import usuarios
    with sqlite3.connect(mundo.db.DB_PATH) as c:
        dono = c.execute("INSERT INTO usuarios (login, senha) VALUES ('teste', 'x')").lastrowid
    cliente = TestClient(api.app)
    cliente.cookies.set(usuarios.COOKIE, usuarios.abrir_sessao(dono))
    return cliente


# ─── Rotas ────────────────────────────────────────────────────────────────────

def test_precisa_de_login(api):
    for rota in ("/v1/sol", "/v1/alertas", "/v1/alertas?depois_de=0"):
        assert TestClient(api.app).get(rota).status_code == 401


def test_usina_traz_os_dados_da_etiqueta(cliente):
    u = cliente.get("/v1/usina").json()
    assert (u["inversor_w"], u["inversor_max_w"], u["entrada_max_w"], u["i_max_mppt_a"]) == (10000, 11000, 13000, 26)
    assert (u["placas"], u["placas_max"], u["ganho_ligacao_pct"]) == (17, 21, 3)


def test_sol(cliente, mundo):
    r = cliente.get("/v1/sol").json()
    (nascer, por), (das, ate) = mundo.sol.horarios(HOJE), mundo.sol.firme(HOJE)
    assert r == {
        "dia": "2026-12-21", "nascer": f"{nascer:%H:%M}", "por": f"{por:%H:%M}",
        "firme_das": f"{das:%H:%M}", "firme_ate": f"{ate:%H:%M}", "latitude": -8.0, "longitude": -35.0,
    }


def test_sol_arredonda_a_posicao(cliente, mundo, monkeypatch):
    monkeypatch.setattr(mundo.config, "LATITUDE", -8.0512345)
    assert cliente.get("/v1/sol").json()["latitude"] == -8.1


def test_alertas_como_o_aplicativo_antigo_pede(cliente, mundo):
    db = mundo.db
    a = db.inserir_alerta("a", "warning", "t", "m")
    db.inserir_alerta("b", "warning", "t", "m")
    db.resolver_alerta("b")
    r = cliente.get("/v1/alertas?apenas_nao_lidos=true&apenas_ativos=true&limite=10").json()
    assert [x["id"] for x in r["alertas"]] == [a] and r["total_nao_lidos"] == 2
    assert {"id", "timestamp", "alert_id", "severity", "title", "message", "resolved", "resolved_at", "lido", "lido_at",
            "ultima_vez", "ocorrencias"} == set(r["alertas"][0])


MAIOR = 2**63 - 1  # o maior número que o SQLite guarda


def test_alertas_depois_de(cliente, mundo):
    db = mundo.db
    vazio = cliente.get("/v1/alertas").json()
    assert vazio["maior_id"] == 0 and len(vazio["banco_id"]) == 16 and vazio["alertas"] == []
    ids = [db.inserir_alerta(n, "warning", "t", "m") for n in "abcd"]
    db.resolver_alerta("b")
    db.marcar_lido([ids[2]])
    r = cliente.get(f"/v1/alertas?depois_de={ids[0]}").json()
    assert [x["id"] for x in r["alertas"]] == ids[1:]
    assert (r["maior_id"], r["banco_id"]) == (ids[-1], vazio["banco_id"])
    assert [x["id"] for x in cliente.get("/v1/alertas?depois_de=0&limite=2").json()["alertas"]] == ids[:2]
    assert cliente.get(f"/v1/alertas?depois_de={MAIOR}").json()["alertas"] == []
    for errado in (-1, MAIOR + 1):
        assert cliente.get(f"/v1/alertas?depois_de={errado}").status_code == 422


def test_alertas_por_ids(cliente, mundo):
    ids = [mundo.db.inserir_alerta(f"n{n}", "warning", "t", "m") for n in range(4)]
    pede = lambda q: cliente.get("/v1/alertas", params={"ids": q, "limite": 1})
    assert [x["id"] for x in pede(f"{ids[2]},{ids[0]}").json()["alertas"]] == [ids[0], ids[2]]
    assert pede("").json()["alertas"] == []
    assert pede(",".join(map(str, range(1, 51)))).status_code == 200
    assert pede(str(MAIOR)).json()["alertas"] == []
    for errado in (",".join(map(str, range(1, 52))), "1,abc", f"1,{MAIOR + 1}", "-1", "9" * 900):
        r = pede(errado)
        assert r.status_code == 422 and isinstance(r.json()["detail"], str)


# ─── Vigia: as leituras pararam de chegar ─────────────────────────────────────

LEITURA = dict(v_pv1=380, i_pv1=20, p_pv1=7600, v_pv2=0, i_pv2=0, p_pv2=0, v_l1=225, v_l2=0, v_l3=0, i_l1=31, i_l2=0, i_l3=0,
               f_grid=60, p_ativa_total=7000, fator_potencia=1, e_dia=20, e_total=1000, temp_inversor=50, status_code=2)


def vigiar(api, mundo, de, ate, desde=None, leitura=None):
    """Roda o vigia de minuto em minuto; `leitura(agora)` diz se chegou leitura."""
    agora = de
    while agora < ate:
        mundo.acertar(agora)
        if leitura and leitura(agora):
            mundo.db.inserir_telemetria(LEITURA)
        api._conferir_dados(desde or de)
        agora += timedelta(minutes=1)


def test_coletor_parou_de_dia(api, mundo):
    mundo.com_telegram()
    vigiar(api, mundo, hora(9), hora(13), leitura=lambda t: not hora(10) <= t < hora(12))
    [a] = mundo.alertas()
    assert (a["alert_id"], a["severity"], a["resolved"]) == ("sem_dados", "critical", 1)
    assert timedelta(minutes=15) <= quando(a["timestamp"]) - hora(9, 59) <= timedelta(minutes=16)
    assert quando(a["resolved_at"]) == hora(12)
    assert "21/12 às 09:59" in a["message"] and len(mundo.enviadas) == 2


def test_coletor_parado_de_noite_so_avisa_com_sol_firme(api, mundo):
    mundo.acertar(hora(18))
    mundo.db.inserir_telemetria(LEITURA)
    vigiar(api, mundo, hora(18), hora(23, 59))
    assert mundo.alertas() == []
    vigiar(api, mundo, hora(0, 0, 22), hora(18, 0, 22))
    [a] = mundo.alertas()
    das, _ = mundo.sol.firme((hora(0, 0, 22)).date())
    assert timedelta(minutes=15) <= quando(a["timestamp"]) - das <= timedelta(minutes=16)


def test_api_que_acabou_de_ligar_espera(api, mundo):
    """O servidor volta às 11h com a última leitura das 9h: dá tempo de o coletor começar."""
    mundo.acertar(hora(9))
    mundo.db.inserir_telemetria(LEITURA)
    vigiar(api, mundo, hora(11), hora(11, 14))
    assert mundo.alertas() == []


def test_uma_queda_avisa_uma_vez(api, mundo):
    """Coletor vivo e inversor mudo: "offline" sai primeiro, e o vigia não abre outro."""
    mundo.rodar(hora(9, 50), hora(11), lambda t: DESLIGADO if t >= hora(10) else {})
    vigiar(api, mundo, hora(10, 6), hora(15), desde=hora(8))
    assert [a["alert_id"] for a in mundo.alertas()] == ["offline"]


def test_offline_encerra_sem_dados(api, mundo):
    mundo.com_telegram()
    for aviso in ("sem_dados", "offline"):
        mundo.tg.send_if_needed(aviso, "critical", "t", "m")
    api._conferir_dados(hora(8))
    assert {a["alert_id"]: a["resolved"] for a in mundo.alertas()} == {"sem_dados": 1, "offline": 0}
    assert len(mundo.enviadas) == 2  # nada de "voltou ao normal" com a queda em andamento


# ─── Vigia: disco ─────────────────────────────────────────────────────────────

Uso = namedtuple("Uso", "total used free")


def disco(api, monkeypatch, total_gb, livre_gb):
    monkeypatch.setattr(api.shutil, "disk_usage", lambda _: Uso(total_gb * 2**30, 0, livre_gb * 2**30))
    api._conferir_disco()


@pytest.mark.parametrize("total, livre, avisa", [(100, 9, True), (30, 4, True), (100, 11, False), (30, 6, False)])
def test_disco(api, mundo, monkeypatch, total, livre, avisa):
    disco(api, monkeypatch, total, livre)
    assert [(a["alert_id"], a["severity"]) for a in mundo.alertas()] == ([("disco_cheio", "warning")] if avisa else [])


def test_disco_uma_vez_por_dia(api, mundo, monkeypatch):
    mundo.com_telegram()
    for h, livre in enumerate((9, 9, 13, 9, 13), start=10):  # enche e esvazia várias vezes no mesmo dia
        mundo.acertar(hora(h))
        disco(api, monkeypatch, 100, livre)
    [a] = mundo.alertas()
    assert a["resolved"] == 1 and "Livre: 9,0 GB (9%)" in a["message"] and len(mundo.enviadas) == 2
    mundo.acertar(hora(3, 0, 22))
    disco(api, monkeypatch, 100, 9)
    assert len(mundo.alertas()) == 1  # de madrugada espera
    mundo.acertar(hora(9, 0, 22))
    disco(api, monkeypatch, 100, 9)
    assert len(mundo.alertas()) == 2


# ─── Vigia: a thread ──────────────────────────────────────────────────────────

def test_vigia_desligado_nos_testes(api, mundo):
    with TestClient(api.app):
        assert api._vigia is None


def test_vigia_liga_uma_vez(api, mundo, monkeypatch):
    voltas = []
    monkeypatch.setattr(mundo.config, "VIGIA_ENABLED", True)
    monkeypatch.setattr(api, "_vigia", None)
    monkeypatch.setattr(api, "_vigiar", lambda: (voltas.append(1), time.sleep(1)))
    for _ in range(3):
        with TestClient(api.app):  # cada entrada chama o início da API de novo
            pass
    assert voltas == [1] and api._vigia.daemon


def test_vigia_manda_depois_a_mensagem_que_faltou(api, mundo, monkeypatch):
    mundo.com_telegram(caiu=lambda t: hora(10) <= t < hora(10, 5))
    mundo.acertar(hora(9, 55))
    mundo.tg.send_if_needed("sem_dados", "critical", "t", "m")
    mundo.db.inserir_telemetria(LEITURA)
    monkeypatch.setattr(api, "time", mundo.acertar(hora(10), hora(10, 10)))
    monkeypatch.setattr(api, "_conferir_disco", lambda: None)
    with pytest.raises(Fim):
        api._vigiar()
    assert mundo.alertas()[0]["resolved_at"][:16] == "2026-12-21 10:01"
    [_, volta] = mundo.enviadas
    assert "voltou a receber dados" in volta and "21/12 10:01" in volta


def test_vigia_segue_depois_de_um_erro(api, mundo, monkeypatch):
    class Chega(BaseException):
        pass
    voltas = []

    def dormir(s):
        voltas.append(s)
        if len(voltas) > 3:
            raise Chega

    def falha(*_):
        raise sqlite3.OperationalError("database is locked")
    discos = []
    monkeypatch.setattr(api, "time", type("T", (), {"sleep": staticmethod(dormir)}))
    monkeypatch.setattr(api, "_conferir_dados", falha)
    monkeypatch.setattr(api, "_conferir_disco", lambda: discos.append(1))
    with pytest.raises(Chega):
        api._vigiar()
    assert voltas == [60] * 4 and discos == [1]
