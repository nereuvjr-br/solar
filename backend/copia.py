"""
copia.py — Cópia de segurança do banco.

A API chama `do_dia()` uma vez por dia (ver "Vigia" em api.py). As cópias ficam em COPIAS_DIR, fora do volume do Docker,
e contêm tudo: contas de luz, usuários e senhas de acesso. Nunca as coloque em uma pasta pública nem no Git.

Pelo terminal, na pasta do projeto:
  docker compose exec api python copia.py                            faz uma cópia agora (esta nunca é apagada sozinha)
  docker compose exec api python copia.py listar
  docker compose stop api collector ws_server &&                     para restaurar, primeiro pare tudo
  docker compose run --rm --no-deps api python copia.py restaurar solar-2026-12-22.db.gz &&
  docker compose up -d
"""

import gzip
import logging
import os
import re
import shutil
import sqlite3
import sys
import tempfile
import time
import zlib
from contextlib import closing, suppress
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Optional

import config
import db

logger = logging.getLogger("copia")

DIAS, MESES = 14, 12              # guarda os últimos 14 dias e a primeira cópia de cada um dos últimos 12 meses
RESERVA = 1024**3                 # não faz a cópia se for deixar o disco com menos de 1 GB
_DIARIA = re.compile(r"solar-(\d{4}-\d{2}-\d{2})\.db\.gz")
_PARCIAL = ".parcial-"


class Erro(Exception):
    """Não deu para copiar ou restaurar; a mensagem explica."""


def _pasta() -> Path:
    if not config.COPIAS_DIR:
        raise Erro("A pasta das cópias não foi definida (COPIAS_DIR).")
    pasta = Path(config.COPIAS_DIR)
    if not pasta.is_dir():
        raise Erro(f"A pasta das cópias não existe: {pasta}")
    return pasta


def _diarias(hoje: date) -> dict[date, Path]:
    """As cópias diárias que existem. Datas no futuro são de um relógio errado: não contam."""
    achadas = {}
    for arquivo in _pasta().iterdir():
        nome = _DIARIA.fullmatch(arquivo.name)
        try:
            dia = date.fromisoformat(nome[1]) if nome else None
        except ValueError:
            continue
        if dia and dia <= hoje and arquivo.stat().st_size:
            achadas[dia] = arquivo
    return achadas


def ultima(hoje: date) -> Optional[date]:
    """O dia da cópia diária mais nova, ou None se não há nenhuma (ou se a pasta sumiu)."""
    try:
        return max(_diarias(hoje), default=None)
    except (Erro, OSError):
        return None


def _conferir(arquivo: Path) -> None:
    """Confere se o arquivo é um banco deste sistema e se está inteiro."""
    try:
        with closing(sqlite3.connect(arquivo)) as conn:
            resultado = conn.execute("PRAGMA integrity_check(1)").fetchone()[0]
            tabelas = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    except sqlite3.DatabaseError as e:
        raise Erro(f"O banco está danificado: {e}") from e
    if resultado != "ok":
        raise Erro(f"O banco está danificado: {resultado}")
    if not {"telemetria_solar", "configuracoes", "alertas"} <= tabelas:
        raise Erro("O arquivo não é um banco deste sistema.")


def _banco() -> Path:
    if not Path(db.DB_PATH).is_file():  # abrir criaria um banco vazio
        raise Erro(f"O banco não existe: {db.DB_PATH}")
    return Path(db.DB_PATH)


def _copiar(destino: Path) -> None:
    """Copia, confere e só então dá o nome final: um arquivo com o nome certo é sempre uma cópia boa."""
    origem, pasta = _banco(), destino.parent
    for resto in pasta.glob(_PARCIAL + "*"):  # de uma cópia interrompida (queda de luz, por exemplo)
        if time.time() - resto.stat().st_mtime > 86400:
            shutil.rmtree(resto, ignore_errors=True)
    tamanho = sum(p.stat().st_size for p in (origem, Path(f"{origem}-wal")) if p.exists())
    if shutil.disk_usage(pasta).free < 2 * tamanho + RESERVA:
        raise Erro("Falta espaço em disco para a cópia de segurança.")

    with tempfile.TemporaryDirectory(prefix=_PARCIAL, dir=pasta) as parcial:
        solto, compactado = Path(parcial, "solar.db"), Path(parcial, "solar.db.gz")
        # backup() é a única forma segura com o coletor gravando: copiar o arquivo perderia o que está no -wal
        with closing(sqlite3.connect(origem)) as de, closing(sqlite3.connect(solto)) as para:
            de.backup(para)
            para.execute("PRAGMA journal_mode = DELETE")  # um arquivo só, sem -wal ao lado
        _conferir(solto)
        with open(solto, "rb") as entrada, open(compactado, "wb") as arquivo:
            with gzip.GzipFile(fileobj=arquivo, mode="wb", compresslevel=6) as saida:
                shutil.copyfileobj(entrada, saida, 1024 * 1024)
            arquivo.flush()
            os.fsync(arquivo.fileno())
        with gzip.open(compactado) as arquivo:  # lê de volta: o gzip confere a soma no fim
            while arquivo.read(1024 * 1024):
                pass
        with suppress(OSError):  # um pendrive não guarda dono nem permissão, e a cópia vale do mesmo jeito
            os.chmod(compactado, 0o600)
            if hasattr(os, "chown"):  # no container tudo é root; o arquivo fica com o dono da pasta no servidor
                dono = pasta.stat()
                os.chown(compactado, dono.st_uid, dono.st_gid)
        os.replace(compactado, destino)


def _apagar_antigas(hoje: date) -> None:
    """Só apaga cópias diárias; as feitas à mão ficam."""
    copias = _diarias(hoje)
    ficam = set(sorted(copias)[-DIAS:])
    primeiras: dict[str, date] = {}
    for dia in sorted(copias):
        primeiras.setdefault(f"{dia:%Y-%m}", dia)
    ficam |= {primeiras[mes] for mes in sorted(primeiras)[-MESES:]}
    for dia, arquivo in copias.items():
        if dia not in ficam:
            arquivo.unlink()


def do_dia(hoje: date) -> bool:
    """Faz a cópia de hoje, se ainda não existe, e apaga as antigas. Diz se fez."""
    if hoje in _diarias(hoje):
        return False
    _banco()
    # Disco externo desligado: o Docker cria a pasta vazia no disco do servidor, e as cópias iriam para o lugar errado
    if db.obter_configs().get("ultima_copia") and not any(_pasta().glob("solar-*.db.gz")):
        raise Erro("As cópias que já existiam sumiram da pasta. O disco das cópias está ligado? "
                   "Se a pasta mudou de propósito, faça uma cópia à mão (copia.py) para recomeçar.")
    destino = _pasta() / f"solar-{hoje:%Y-%m-%d}.db.gz"
    _copiar(destino)
    logger.info("Cópia de segurança feita: %s (%.1f MB)", destino.name, destino.stat().st_size / 1024**2)
    try:  # a cópia já está feita: o que falhar aqui se resolve amanhã
        db.salvar_config("ultima_copia", destino.name)
        _apagar_antigas(hoje)
    except (OSError, sqlite3.Error) as e:
        logger.warning("Cópia feita, mas não terminei a arrumação: %s", e)
    return True


def agora() -> Path:
    """Uma cópia extra, feita à mão."""
    destino = _pasta() / f"solar-{datetime.now():%Y-%m-%d-%H%M%S}-manual.db.gz"
    _copiar(destino)
    return destino


def _ultima_leitura() -> Optional[str]:
    try:
        with closing(sqlite3.connect(db.DB_PATH)) as conn:
            return conn.execute("SELECT MAX(timestamp) FROM telemetria_solar").fetchone()[0]
    except sqlite3.DatabaseError:
        return None  # banco danificado ou vazio: é para isso que a cópia existe


def restaurar(nome: str) -> Path:
    """Troca o banco pela cópia. O banco atual não é apagado: só muda de nome. Devolve onde ele ficou."""
    copia, atual = Path(nome), Path(db.DB_PATH)
    if not copia.is_file():
        copia = _pasta() / copia.name
    if not copia.is_file():
        raise Erro(f"Não achei a cópia: {copia}")
    lido = _ultima_leitura()
    if lido and abs(datetime.now() - datetime.fromisoformat(lido)) < timedelta(seconds=30):
        print("Conferindo se o coletor parou (30 segundos)...", flush=True)  # de dia ele grava a cada 10 s
        time.sleep(30)
        if _ultima_leitura() != lido:
            raise Erro("O coletor ainda está gravando. Pare tudo antes: docker compose stop api collector ws_server")

    with tempfile.TemporaryDirectory(prefix=_PARCIAL, dir=atual.parent) as parcial:
        novo = Path(parcial, "solar.db")
        try:
            with (gzip.open if copia.suffix == ".gz" else open)(copia, "rb") as entrada, open(novo, "wb") as saida:
                shutil.copyfileobj(entrada, saida, 1024 * 1024)
        except (EOFError, gzip.BadGzipFile, zlib.error) as e:
            raise Erro(f"A cópia está danificada: {e}") from e
        except OSError as e:
            raise Erro(f"Não consegui ler a cópia ou gravar o banco novo (falta espaço em disco?): {e}") from e
        _conferir(novo)
        with closing(sqlite3.connect(novo)) as conn:
            # Banco com identidade nova: os celulares percebem a troca e recomeçam a contagem dos avisos
            conn.execute("DELETE FROM configuracoes WHERE chave = 'banco_id'")
            conn.commit()
        guardado = Path(f"{atual}.substituido-{datetime.now():%Y%m%d-%H%M%S}")
        for sufixo in ("", "-wal", "-shm"):
            if os.path.exists(f"{atual}{sufixo}"):
                os.replace(f"{atual}{sufixo}", f"{guardado}{sufixo}")
        os.replace(novo, atual)
    db.init_db()
    return guardado


def _principal(args: list[str]) -> None:
    if not args:
        print("Cópia feita:", agora())
    elif args == ["listar"]:
        for arquivo in sorted(_pasta().glob("solar-*.db.gz")):
            print(f"{arquivo.name}  {arquivo.stat().st_size / 1024**2:.1f} MB")
    elif len(args) == 2 and args[0] == "restaurar":
        print("Banco restaurado. O anterior ficou em:", restaurar(args[1]))
    else:
        raise Erro("Use: copia.py | copia.py listar | copia.py restaurar NOME")


if __name__ == "__main__":
    try:
        _principal(sys.argv[1:])
    except Erro as e:
        sys.exit(str(e))
