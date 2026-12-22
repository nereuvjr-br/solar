"""Uma linha ativa por aviso: gravação, reabertura e a passagem da tabela antiga para a nova."""

import os
import sqlite3
import subprocess
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

import pytest

from conftest import hora

BACKEND = Path(__file__).resolve().parent.parent

# A tabela como está em produção, antes desta mudança
TABELA_ANTIGA = """
    CREATE TABLE alertas (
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
    );
    CREATE INDEX idx_alertas_ts ON alertas (timestamp DESC);
    CREATE TABLE configuracoes (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
    INSERT INTO configuracoes VALUES ('intervalo_noturno', '300');
"""


def banco_antigo(caminho):
    c = sqlite3.connect(caminho)
    c.execute("PRAGMA journal_mode=WAL")
    c.executescript(TABELA_ANTIGA)
    linha = lambda n, tipo, resolvido: (
        str(hora(10) + timedelta(seconds=10 * n)), tipo, "critical", "t", "m", resolvido, str(hora(11)) if resolvido else None)
    linhas = [linha(n, "i_pv1_crit", 1) for n in range(131)] + [linha(200, "i_pv1_crit", 0)]
    linhas += [linha(n, "temp_warn", 0) for n in range(300, 330)] + [linha(400, "offline", 0)]
    c.executemany(
        "INSERT INTO alertas (timestamp, alert_id, severity, title, message, resolved, resolved_at) VALUES (?,?,?,?,?,?,?)", linhas)
    c.commit()
    c.close()
    return len(linhas)


def conferir_migrado(caminho, total):
    c = sqlite3.connect(caminho)
    try:
        assert c.execute("SELECT COUNT(*), MAX(id) FROM alertas").fetchone() == (total, total)  # nada se perde
        ativos = c.execute("SELECT alert_id, id, ocorrencias, ultima_vez FROM alertas WHERE resolved = 0 ORDER BY id").fetchall()
        assert ativos == [("temp_warn", total - 1, 1, None), ("offline", total, 1, None)]
        assert c.execute("SELECT COUNT(*) FROM alertas WHERE resolved = 1 AND resolved_at IS NULL").fetchone()[0] == 0
        assert c.execute("SELECT resolved_at FROM alertas WHERE id = 1").fetchone()[0] == str(hora(11))  # o que já estava certo não muda
        with pytest.raises(sqlite3.IntegrityError):
            c.execute("INSERT INTO alertas (timestamp, alert_id, severity, title, message) VALUES ('x','offline','info','t','m')")
        assert c.execute("SELECT COUNT(*) FROM configuracoes WHERE chave = 'banco_id' AND length(valor) = 16").fetchone()[0] == 1
        assert c.execute("SELECT valor FROM configuracoes WHERE chave = 'intervalo_noturno'").fetchone()[0] == "300"
    finally:
        c.close()


def test_migracao(mundo, monkeypatch, tmp_path):
    caminho = str(tmp_path / "antigo.db")
    total = banco_antigo(caminho)
    monkeypatch.setattr(mundo.db, "DB_PATH", caminho)
    mundo.db.init_db()
    conferir_migrado(caminho, total)
    banco = mundo.db.situacao_alertas()
    mundo.db.init_db()  # de novo: nada muda
    conferir_migrado(caminho, total)
    assert mundo.db.situacao_alertas() == banco == {"banco_id": banco["banco_id"], "maior_id": total}


@pytest.mark.parametrize("antigo", [True, False])
def test_varios_containers_ao_mesmo_tempo(tmp_path, antigo):
    """Vários processos abrem o banco no mesmo instante, com a tabela antiga e com o banco ainda por criar."""
    caminho = str(tmp_path / "junto.db")
    total = banco_antigo(caminho) if antigo else 0
    codigo = "import sys, time, db\nwhile time.time() < float(sys.argv[1]): pass\ndb.init_db()"
    largada = str(time.time() + 1.5)  # todos esperam o mesmo instante
    env = {**os.environ, "DB_PATH": caminho, "PYTHONDONTWRITEBYTECODE": "1"}
    ps = [subprocess.Popen([sys.executable, "-c", codigo, largada], cwd=BACKEND, env=env, stderr=subprocess.PIPE) for _ in range(6)]
    for p in ps:
        _, erro = p.communicate(timeout=50)
        assert p.returncode == 0, erro.decode(errors="replace")
    if antigo:
        conferir_migrado(caminho, total)


def test_repeticao_atualiza_a_linha(mundo):
    r, db = mundo.relogio, mundo.db
    a = db.inserir_alerta("temp_warn", "warning", "t", "65 graus")
    db.marcar_lido([a])
    r.passou += 60
    assert db.inserir_alerta("temp_warn", "warning", "t", "66 graus") == a
    r.passou += 60
    assert db.inserir_alerta("temp_warn", "warning", "t", "67 graus", continua=True) == a
    [x] = mundo.alertas()
    assert (x["message"], x["ocorrencias"], x["ultima_vez"], x["resolved"]) == ("67 graus", 2, "2026-12-21 10:02:00", 0)
    assert x["timestamp"] == "2026-12-21 10:00:00" and x["lido"] == 1
    assert db.inserir_alerta("freq", "warning", "t", "m") != a


@pytest.mark.parametrize("minutos, reabre", [(29, True), (31, False)])
def test_reabre_antes_de_30_minutos(mundo, minutos, reabre):
    db = mundo.db
    a = db.inserir_alerta("offline", "critical", "t", "m")
    db.marcar_lido([a])
    assert db.resolver_alerta("offline") == 1 and db.resolver_alerta("offline") == 0
    mundo.relogio.passou += minutos * 60
    b = db.inserir_alerta("offline", "critical", "t", "m")
    assert (a == b) is reabre
    x = mundo.alertas()[-1]
    # Se a pessoa já tinha lido, a volta do problema conta como não lida
    assert (x["resolved"], x["resolved_at"], x["lido"], x["ocorrencias"]) == (0, None, 0, 2 if reabre else 1)


def test_piorou_cria_linha_nova(mundo):
    db = mundo.db
    a = db.inserir_alerta("x", "warning", "atenção", "m")
    b = db.inserir_alerta("x", "critical", "grave", "m")
    assert b > a and [x["resolved"] for x in mundo.alertas()] == [1, 0]
    assert db.inserir_alerta("x", "warning", "atenção", "m") == b  # melhorar não rebaixa nem cria outra
    assert (mundo.alertas()[-1]["severity"], mundo.alertas()[-1]["title"]) == ("critical", "grave")
    db.resolver_alerta("x")
    assert db.inserir_alerta("x", "critical", "grave", "m") == b


def test_reaberto_nao_impede_o_seguinte(mundo):
    """Depois de resolvido há mais de 30 min, o próximo caso tem id novo, mesmo com linhas antigas no meio."""
    db, ids = mundo.db, []
    for _ in range(3):
        ids.append(db.inserir_alerta("fault", "critical", "t", "m"))
        db.resolver_alerta("fault")
        mundo.relogio.passou += 3600
    assert ids == sorted(set(ids)) and len(ids) == 3


def test_consultas(mundo):
    db = mundo.db
    ids = [db.inserir_alerta(nome, "warning", "t", "m") for nome in "abcd"]
    db.resolver_alerta("b")
    db.marcar_lido([ids[2]])
    assert [x["id"] for x in db.obter_alertas(depois_de=ids[0])] == ids[1:]
    assert [x["id"] for x in db.obter_alertas(depois_de=ids[0], limite=2)] == ids[1:3]
    assert [x["id"] for x in db.obter_alertas(ids=[ids[3], ids[1], 999])] == [ids[1], ids[3]]
    assert db.obter_alertas(ids=[]) == []
    assert [x["id"] for x in db.obter_alertas(apenas_ativos=True, apenas_nao_lidos=True)] == [ids[3], ids[0]]
    assert db.alertas_ativos() == {"a", "c", "d"}
    assert db.situacao_alertas()["maior_id"] == ids[-1]


def test_uma_vez_por_dia_olha_a_data(mundo):
    mundo.acertar(datetime(2026, 12, 21, 23, 59))
    mundo.db.inserir_alerta("disco_cheio", "warning", "t", "m")
    assert mundo.db.alerta_no_dia("disco_cheio", datetime(2026, 12, 21).date())
    assert not mundo.db.alerta_no_dia("disco_cheio", datetime(2026, 12, 22).date())
    assert not mundo.db.alerta_no_dia("disco_cheio", datetime(2026, 12, 20).date())


# ─── Telegram ─────────────────────────────────────────────────────────────────

def test_telegram_nao_repete_nem_perde_a_volta(mundo):
    tg, r = mundo.com_telegram().tg, mundo.relogio
    tg.send_if_needed("fault", "critical", "Defeito", "m")
    tg.resolve_if_active("fault", "Voltou")
    r.passou += 300
    tg.send_if_needed("fault", "critical", "Defeito", "m")  # voltou logo: é o mesmo caso
    tg.resolve_if_active("fault", "Voltou")
    assert ["Defeito" in m for m in mundo.enviadas] == [True, False]
    r.passou += 1800
    tg.send_if_needed("fault", "critical", "Defeito", "m")
    assert len(mundo.enviadas) == 3


def test_telegram_nao_diz_que_voltou_se_o_problema_ja_voltou(mundo):
    """A volta ao normal não foi enviada e o problema recomeçou: a mensagem antiga não vale mais."""
    fora = [False]
    tg, r = mundo.com_telegram(caiu=lambda t: fora[0]).tg, mundo.relogio
    tg.send_if_needed("fault", "critical", "Defeito", "m")
    fora[0] = True
    assert tg.resolve_if_active("fault", "Voltou")  # no banco, está encerrado
    tg.send_if_needed("fault", "critical", "Defeito", "m")
    fora[0] = False
    r.passou += 120
    tg.mandar_voltas()
    assert len(mundo.enviadas) == 1
    tg.resolve_if_active("fault", "Voltou")
    assert ["Voltou" in m for m in mundo.enviadas] == [False, True]


def test_telegram_fora_do_ar_tenta_uma_vez_por_minuto(mundo):
    """Cada tentativa pode prender o coletor por 10 s, então vale um limite só para todas as mensagens."""
    fora = [False]
    tg, r = mundo.com_telegram(caiu=lambda t: fora[0]).tg, mundo.relogio
    for x in "abc":
        tg.send_if_needed(x, "critical", f"Problema {x}", "m")
    fora[0], antes = True, len(mundo.tentativas)
    for x in "abc":
        tg.resolve_if_active(x, f"Fim {x}")
    for _ in range(30):  # 5 minutos
        r.passou += 10
        tg.mandar_voltas()
    assert len(mundo.tentativas) - antes == 6
    fora[0] = False
    r.passou += 60
    tg.mandar_voltas()
    tg.mandar_voltas()
    assert [m.split("*")[1] for m in mundo.enviadas[3:]] == ["Fim a", "Fim b", "Fim c"]


def test_telegram_lembra_do_envio_depois_de_reiniciar(mundo):
    tg = mundo.com_telegram().tg
    tg.send_if_needed("offline", "critical", "Sem comunicação", "m")
    mundo.novo_processo()
    tg.send_if_needed("offline", "critical", "Sem comunicação", "m", continua=True)
    tg.resolve_if_active("offline", "Voltou")
    assert ["Sem comunicação" in m for m in mundo.enviadas] == [True, False]


def test_telegram_coletor_e_api_nao_apagam_um_o_do_outro(mundo):
    tg = mundo.com_telegram().tg
    tg.send_if_needed("offline", "critical", "t", "m")
    tg._last_sent.clear()  # a API não sabe o que o coletor enviou
    tg.send_if_needed("sem_dados", "critical", "t", "m")
    assert set(tg._load_last_sent()) == {"offline", "sem_dados"}


def test_telegram_avisa_quando_piora(mundo):
    tg = mundo.com_telegram().tg
    tg.send_if_needed("x", "warning", "t", "m")
    tg.send_if_needed("x", "critical", "t", "m")
    tg.send_if_needed("x", "critical", "t", "m")
    assert len(mundo.enviadas) == 2


def test_resolver_sem_avisar(mundo):
    tg = mundo.com_telegram().tg
    tg.send_if_needed("sem_dados", "critical", "t", "m")
    tg.resolve_if_active("sem_dados", "", avisar=False)
    assert len(mundo.enviadas) == 1 and mundo.alertas()[0]["resolved"] == 1
