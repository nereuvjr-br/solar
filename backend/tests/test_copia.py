"""A cópia de segurança do banco: fazer, conferir, limpar, avisar quando para e restaurar."""

import gc
import gzip
import os
import shutil
import sqlite3
import subprocess
import sys
from collections import namedtuple
from contextlib import closing
from datetime import date, datetime, timedelta
from pathlib import Path

import pytest

from conftest import HOJE, Fim, hora

Uso = namedtuple("Uso", "total used free")


def ler(mundo, quando):
    """Chega uma leitura do inversor neste horário."""
    with closing(sqlite3.connect(mundo.db.DB_PATH)) as c:
        c.execute("INSERT INTO telemetria_solar (timestamp, v_pv1, e_dia) VALUES (?, 380, 5)", (f"{quando:%Y-%m-%d %H:%M:%S}",))
        c.commit()


@pytest.fixture
def copia(mundo, monkeypatch, tmp_path):
    import api
    import copia
    import faturas
    import usuarios
    pasta = tmp_path / "copias"
    pasta.mkdir()
    monkeypatch.setattr(mundo.config, "COPIAS_DIR", str(pasta))
    monkeypatch.setattr(copia.shutil, "disk_usage", lambda _: Uso(100 * 2**30, 0, 50 * 2**30))
    faturas.init_schema()
    usuarios.init_schema()
    mundo.acertar(hora(10))
    ler(mundo, hora(9))
    copia.api, copia.pasta = api, pasta
    return copia


def nomes(copia):
    return sorted(p.name for p in copia.pasta.iterdir())


def dentro(arquivo, sql, tmp_path):
    solto = tmp_path / "aberto.db"
    solto.write_bytes(gzip.decompress(arquivo.read_bytes()))
    with closing(sqlite3.connect(solto)) as c:
        return c.execute(sql).fetchall()


# ─── Fazer ────────────────────────────────────────────────────────────────────

def test_copia_do_dia(copia, mundo, tmp_path):
    with closing(mundo.db.get_connection()) as outra:  # com outro processo usando o banco, a leitura ainda está só no -wal
        assert os.path.getsize(mundo.db.DB_PATH + "-wal") > 0
        assert copia.do_dia(HOJE) is True
        outra.execute("SELECT 1")
    [arquivo] = copia.pasta.iterdir()
    assert arquivo.name == "solar-2026-12-21.db.gz"
    assert dentro(arquivo, "SELECT timestamp, e_dia FROM telemetria_solar", tmp_path) == [("2026-12-21 09:00:00", 5.0)]
    assert dentro(arquivo, "PRAGMA journal_mode", tmp_path) == [("delete",)]
    if os.name == "posix":
        assert arquivo.stat().st_mode & 0o777 == 0o600


def test_uma_por_dia(copia):
    assert [copia.do_dia(HOJE), copia.do_dia(HOJE), copia.do_dia(HOJE + timedelta(1))] == [True, False, True]


def test_copia_durante_a_gravacao(copia, mundo, tmp_path):
    with closing(sqlite3.connect(mundo.db.DB_PATH)) as c:
        c.execute("BEGIN IMMEDIATE")
        c.execute("INSERT INTO telemetria_solar (timestamp) VALUES ('2026-12-21 09:00:10')")  # ainda não confirmada
        copia.do_dia(HOJE)
        c.commit()
    assert dentro(copia.pasta / "solar-2026-12-21.db.gz", "SELECT COUNT(*) FROM telemetria_solar", tmp_path) == [(1,)]


def test_banco_danificado_nao_vira_copia(copia, mundo, monkeypatch, tmp_path):
    estragado = tmp_path / "estragado.db"
    with closing(sqlite3.connect(mundo.db.DB_PATH)) as c, closing(sqlite3.connect(estragado)) as d:
        c.backup(d)
        d.execute("PRAGMA journal_mode = DELETE")
    bytes_ = bytearray(estragado.read_bytes())
    bytes_[4096:12288] = b"\xff" * 8192
    estragado.write_bytes(bytes_)
    monkeypatch.setattr(mundo.db, "DB_PATH", str(estragado))
    with pytest.raises((copia.Erro, sqlite3.DatabaseError)):
        copia.do_dia(HOJE)
    assert nomes(copia) == []


def test_sem_banco_nao_cria_um_vazio(copia, mundo, monkeypatch, tmp_path):
    monkeypatch.setattr(mundo.db, "DB_PATH", str(tmp_path / "nada.db"))
    with pytest.raises(copia.Erro, match="não existe"):
        copia.do_dia(HOJE)
    assert not (tmp_path / "nada.db").exists() and nomes(copia) == []


def test_falta_de_espaco(copia, monkeypatch):
    monkeypatch.setattr(copia.shutil, "disk_usage", lambda _: Uso(100 * 2**30, 0, 2**30))
    with pytest.raises(copia.Erro, match="espaço"):
        copia.do_dia(HOJE)
    assert nomes(copia) == []


def test_resto_de_copia_interrompida(copia):
    velho, novo = copia.pasta / ".parcial-velho", copia.pasta / ".parcial-novo"
    for p in (velho, novo):
        p.mkdir()
        (p / "solar.db").write_bytes(b"x")
    os.utime(velho, (1, 1))
    copia.do_dia(HOJE)
    assert nomes(copia) == [".parcial-novo", "solar-2026-12-21.db.gz"]


# ─── Guardar e apagar ─────────────────────────────────────────────────────────

def test_guarda_14_dias_e_12_meses(copia):
    dia = date(2025, 7, 17)
    while dia < HOJE:
        (copia.pasta / f"solar-{dia}.db.gz").write_bytes(b"x")
        dia += timedelta(1)
    extras = ["solar-2025-08-01-101010-manual.db.gz", "outro.txt", "solar-2030-01-01.db.gz", "solar-2026-99-99.db.gz"]
    for nome in extras:
        (copia.pasta / nome).write_bytes(b"x")
    copia.do_dia(HOJE)
    ficaram = [n for n in nomes(copia) if n not in extras]
    assert set(extras) <= set(nomes(copia))
    dias = [f"solar-2026-12-{d:02d}.db.gz" for d in range(8, 22)]
    meses = [f"solar-2026-{m:02d}-01.db.gz" for m in range(1, 13)]
    assert ficaram == sorted(set(dias + meses))


def test_ultima(copia):
    assert copia.ultima(HOJE) is None
    for nome, conteudo in (("solar-2026-12-10.db.gz", b"x"), ("solar-2026-12-20.db.gz", b""), ("solar-2030-01-01.db.gz", b"x")):
        (copia.pasta / nome).write_bytes(conteudo)
    assert copia.ultima(HOJE) == date(2026, 12, 10)  # vazia ou de um relógio errado não conta
    copia.pasta.rename(copia.pasta.with_name("sumiu"))
    assert copia.ultima(HOJE) is None


# ─── Avisar ───────────────────────────────────────────────────────────────────

def test_aviso_so_depois_de_dois_dias(copia, mundo, monkeypatch):
    mundo.com_telegram()
    copia.api._conferir_copia()
    assert nomes(copia) == ["solar-2026-12-21.db.gz"] and mundo.alertas() == []

    funciona = copia._copiar

    def falha(_):
        raise copia.Erro("Falta espaço em disco para a cópia de segurança.")
    monkeypatch.setattr(copia, "_copiar", falha)
    for dia, h, quantos in ((22, 10, 0), (23, 3, 0), (23, 10, 1), (23, 15, 1), (24, 9, 1)):
        mundo.acertar(hora(h, 0, dia))
        copia.api._conferir_copia()
        assert len(mundo.alertas()) == quantos, (dia, h)
    [a] = mundo.alertas()
    assert (a["alert_id"], a["severity"], a["resolved"]) == ("copia_atrasada", "warning", 0)
    assert "Última cópia: 21/12/2026" in a["message"] and "Motivo: Falta espaço" in a["message"]

    monkeypatch.setattr(copia, "_copiar", funciona)
    mundo.acertar(hora(10, 0, 24))
    copia.api._conferir_copia()
    assert mundo.alertas()[0]["resolved"] == 1 and "voltou a funcionar" in mundo.enviadas[-1]


def test_pasta_que_nao_existe_avisa(copia, mundo):
    copia.pasta.rmdir()
    copia.api._conferir_copia()
    [a] = mundo.alertas()
    assert "Não encontrei nenhuma cópia" in a["message"] and "não existe" in a["message"]


def test_disco_das_copias_desligado(copia, mundo):
    """O Docker põe uma pasta vazia no lugar: a cópia não pode ir para o disco errado em silêncio."""
    copia.api._conferir_copia()
    assert mundo.alertas() == []
    disco = copia.pasta.with_name("disco-externo")
    copia.pasta.rename(disco)
    copia.pasta.mkdir()
    copia.api._conferir_copia()  # ainda no mesmo dia
    [a] = mundo.alertas()
    assert "O disco das cópias está ligado?" in a["message"] and nomes(copia) == []
    copia.pasta.rmdir()
    disco.rename(copia.pasta)
    mundo.acertar(hora(9, 0, 22))
    copia.api._conferir_copia()
    assert mundo.alertas()[0]["resolved"] == 1 and len(nomes(copia)) == 2


def test_pasta_nova_de_proposito(copia, mundo):
    copia.do_dia(HOJE)
    (copia.pasta / "solar-2026-12-21.db.gz").unlink()
    with pytest.raises(copia.Erro, match="copia.py"):
        copia.do_dia(HOJE)
    copia.agora()
    assert copia.do_dia(HOJE) is True


def test_motivo_tecnico_nao_estraga_o_telegram(copia, mundo, monkeypatch):
    """Um "_" ou "*" sozinho faz o Telegram recusar a mensagem inteira."""
    mundo.com_telegram()

    def falha(_):
        raise copia.Erro("O banco está danificado: wrong # of entries in index idx_ts")
    monkeypatch.setattr(copia, "_copiar", falha)
    copia.api._conferir_copia()
    assert "index idx\\_ts" in mundo.enviadas[-1]
    assert "index idx_ts" in mundo.alertas()[0]["message"]  # no painel e no celular, sem a barra


def test_desligada_sem_pasta_definida(copia, mundo, monkeypatch):
    monkeypatch.setattr(mundo.config, "COPIAS_DIR", "")
    copia.api._conferir_copia()
    assert mundo.alertas() == [] and nomes(copia) == []


def test_vigia_copia_logo_depois_da_meia_noite(copia, mundo, monkeypatch):
    monkeypatch.setattr(copia.api, "time", mundo.acertar(hora(22), hora(3, 0, 22)))
    monkeypatch.setattr(copia.api, "_conferir_dados", lambda _: None)
    monkeypatch.setattr(copia.api, "_conferir_disco", lambda: None)
    quando, fazer = [], copia._copiar
    monkeypatch.setattr(copia, "_copiar", lambda d: (quando.append(mundo.relogio.agora), fazer(d)))
    with pytest.raises(Fim):
        copia.api._vigiar()
    assert nomes(copia) == ["solar-2026-12-21.db.gz", "solar-2026-12-22.db.gz"]
    assert quando[1] - hora(0, 0, 22) <= timedelta(hours=1, minutes=1)


# ─── Restaurar ────────────────────────────────────────────────────────────────

@pytest.fixture
def parado(copia, mundo):
    """Nenhum processo com o banco aberto, como depois de `docker compose stop`."""
    mundo._aberta.close()
    gc.collect()  # no Windows, uma conexão ainda não recolhida impede trocar o arquivo
    return copia


def linhas(mundo, sql):
    with closing(sqlite3.connect(mundo.db.DB_PATH)) as c:
        return c.execute(sql).fetchall()


def test_ida_e_volta(parado, mundo):
    antes = mundo.db.situacao_alertas()
    parado.do_dia(HOJE)
    ler(mundo, hora(9, 30))
    mundo.db.inserir_alerta("a", "warning", "t", "m")
    guardado = parado.restaurar("solar-2026-12-21.db.gz")
    assert linhas(mundo, "SELECT timestamp FROM telemetria_solar") == [("2026-12-21 09:00:00",)]
    assert linhas(mundo, "SELECT COUNT(*) FROM alertas") == [(0,)]
    depois = mundo.db.situacao_alertas()
    assert len(depois["banco_id"]) == 16 and depois["banco_id"] != antes["banco_id"]  # o celular percebe a troca
    with closing(sqlite3.connect(guardado)) as c:  # o banco de antes continua lá, inteiro
        assert c.execute("SELECT COUNT(*) FROM telemetria_solar").fetchone() == (2,)
    assert not [p for p in os.listdir(os.path.dirname(mundo.db.DB_PATH)) if p.startswith(".parcial")]


def test_restaura_por_cima_de_um_banco_danificado(parado, mundo):
    parado.do_dia(HOJE)
    for sufixo in ("", "-wal", "-shm"):
        with open(mundo.db.DB_PATH + sufixo, "wb") as f:
            f.write(b"lixo" * 5000)
    parado.restaurar("solar-2026-12-21.db.gz")
    assert linhas(mundo, "SELECT COUNT(*) FROM telemetria_solar") == [(1,)]


def test_restaura_sem_banco(parado, mundo):
    parado.do_dia(HOJE)
    for sufixo in ("", "-wal", "-shm"):
        if os.path.exists(mundo.db.DB_PATH + sufixo):
            os.remove(mundo.db.DB_PATH + sufixo)
    parado.restaurar("solar-2026-12-21.db.gz")
    assert linhas(mundo, "SELECT COUNT(*) FROM telemetria_solar") == [(1,)]


@pytest.mark.parametrize("estrago", ["cortada", "trocada", "outro banco", "texto"])
def test_copia_ruim_nao_mexe_no_banco(parado, mundo, estrago, tmp_path):
    parado.do_dia(HOJE)
    arquivo = parado.pasta / "solar-2026-12-21.db.gz"
    b = arquivo.read_bytes()
    if estrago == "cortada":
        arquivo.write_bytes(b[: len(b) // 2])
    elif estrago == "trocada":
        arquivo.write_bytes(b[:200] + bytes(x ^ 0xFF for x in b[200:260]) + b[260:])
    elif estrago == "texto":
        arquivo.write_bytes(gzip.compress(b"nada a ver" * 1000))
    else:
        with closing(sqlite3.connect(tmp_path / "outro.db")) as c:
            c.execute("CREATE TABLE x (y)")
        arquivo.write_bytes(gzip.compress((tmp_path / "outro.db").read_bytes()))
    with pytest.raises(parado.Erro):
        parado.restaurar(arquivo.name)
    assert linhas(mundo, "SELECT COUNT(*) FROM telemetria_solar") == [(1,)]
    assert not [p for p in os.listdir(os.path.dirname(mundo.db.DB_PATH)) if "substituido" in p]


def test_nao_restaura_com_o_coletor_gravando(parado, mundo, monkeypatch):
    parado.do_dia(HOJE)
    ler(mundo, datetime.now())
    monkeypatch.setattr(parado.time, "sleep", lambda s: ler(mundo, datetime.now() + timedelta(seconds=s)))
    with pytest.raises(parado.Erro, match="Pare tudo"):
        parado.restaurar("solar-2026-12-21.db.gz")
    with pytest.raises(parado.Erro, match="Não achei"):
        parado.restaurar("solar-2020-01-01.db.gz")


def test_restaura_logo_depois_de_parar(parado, mundo, monkeypatch):
    """De dia, a última leitura tem poucos segundos quando o `docker compose stop` termina."""
    parado.do_dia(HOJE)
    ler(mundo, datetime.now())
    esperas = []
    monkeypatch.setattr(parado.time, "sleep", esperas.append)
    parado.restaurar("solar-2026-12-21.db.gz")
    assert esperas == [30] and linhas(mundo, "SELECT COUNT(*) FROM telemetria_solar") == [(1,)]


def test_disco_cheio_ao_restaurar_nao_culpa_a_copia(parado, mundo, monkeypatch):
    parado.do_dia(HOJE)

    def cheio(*_):
        raise OSError(28, "No space left on device")
    monkeypatch.setattr(parado.shutil, "copyfileobj", cheio)
    with pytest.raises(parado.Erro, match="falta espaço"):
        parado.restaurar("solar-2026-12-21.db.gz")
    assert linhas(mundo, "SELECT COUNT(*) FROM telemetria_solar") == [(1,)]


@pytest.mark.skipif(not shutil.which("sh"), reason="roda o docker-entrypoint.sh de verdade")
@pytest.mark.parametrize("estrago", ["lixo", "cortado", "vazio"])
def test_restaura_pelo_container_com_o_banco_danificado(parado, mundo, estrago):
    """O começo do container abre o banco; com ele danificado, parava ali e a restauração nem começava."""
    parado.do_dia(HOJE)
    banco = Path(mundo.db.DB_PATH)
    b = banco.read_bytes()
    banco.write_bytes({"lixo": b"\xff" * 40000, "cortado": b[: len(b) // 2], "vazio": b""}[estrago])
    for sufixo in ("-wal", "-shm"):
        Path(f"{banco}{sufixo}").unlink(missing_ok=True)
    raiz = Path(__file__).resolve().parent.parent
    r = subprocess.run(
        ["sh", "docker-entrypoint.sh", "python", "copia.py", "restaurar", "solar-2026-12-21.db.gz"], cwd=raiz, capture_output=True, text=True,
        env={**os.environ, "DB_PATH": str(banco), "COPIAS_DIR": str(parado.pasta), "PATH": f"{Path(sys.executable).parent}{os.pathsep}{os.environ['PATH']}"},
    )
    assert r.returncode == 0, r.stderr
    assert linhas(mundo, "SELECT COUNT(*) FROM telemetria_solar") == [(1,)]


def test_terminal(parado, capsys):
    parado._principal([])
    parado._principal(["listar"])
    assert capsys.readouterr().out.count("-manual.db.gz") == 2
    with pytest.raises(parado.Erro):
        parado._principal(["apagar"])


def test_vai_para_a_imagem_do_docker():
    """Todo módulo que a API importa precisa estar no COPY do Dockerfile."""
    raiz = Path(__file__).resolve().parent.parent
    docker = (raiz / "Dockerfile").read_text(encoding="utf-8")
    faltam = [p.name for p in raiz.glob("*.py") if p.name not in docker and p.stem in sys.modules]
    assert faltam == []
