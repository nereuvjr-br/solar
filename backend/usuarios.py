"""
usuarios.py — Usuários, senhas e sessões do painel.

Só o master (USUARIO_MASTER) cria usuários e mexe nas configurações; os outros veem o resto
do painel. O PIN é guardada com scrypt e a sessão
é um código aleatório em cookie, do qual o banco só guarda o hash.

Pelo terminal (ex.: ninguém lembra o PIN; só aqui se cria o master):
  python usuarios.py listar
  python usuarios.py criar <usuario>   (é aqui que se cria o master, se ele ainda não existir)
  python usuarios.py senha <usuario>
"""

import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import sys
import threading
import time
from collections import defaultdict
from contextlib import closing
from typing import Optional

import db

COOKIE = "sessao"
# O único usuário que gerencia usuários e configurações. O nome fica reservado.
MASTER = os.getenv("USUARIO_MASTER", "nereuvjr").strip().lower()
DURACAO_SESSAO_S = 30 * 24 * 3600

SENHA_MAX = 128
_SENHA_OK = re.compile(r"[0-9]{6}")
_LOGIN_OK = re.compile(r"[a-z0-9][a-z0-9._@+-]{2,59}")

# Tentativas de senha por usuário. Com a conta bloqueada, quem já está dentro continua.
# São só 6 números: este limite é o que impede testar todas as combinações.
MAX_FALHAS, JANELA_FALHAS_S = 5, 15 * 60
_falhas: dict = defaultdict(list)
_trava = threading.Lock()
# Cada verificação usa 16 MB; o limite impede que muitas tentativas esgotem a memória
_vagas = threading.Semaphore(4)


class Erro(ValueError):
    """Mensagem pronta para mostrar a quem está usando o painel."""


class MuitasTentativas(Erro):
    pass


def init_schema() -> None:
    with closing(db.get_connection()) as c, c:
        c.execute("""
            CREATE TABLE IF NOT EXISTS usuarios (
                id            INTEGER PRIMARY KEY AUTOINCREMENT,
                login         TEXT NOT NULL UNIQUE,
                senha         TEXT NOT NULL,
                criado_em     DATETIME NOT NULL DEFAULT (datetime('now','localtime')),
                ultimo_acesso DATETIME
            )""")
        c.execute("""
            CREATE TABLE IF NOT EXISTS sessoes (
                codigo     TEXT PRIMARY KEY,
                usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
                expira_em  INTEGER NOT NULL
            )""")
        # O login antigo guardava a senha sem proteção
        c.execute("DELETE FROM configuracoes WHERE chave IN ('admin_user','admin_password','jwt_secret_key')")


# ─── Senhas ───────────────────────────────────────────────────────────────────

def _derivar(senha: str, sal: bytes) -> bytes:
    with _vagas:
        return hashlib.scrypt(senha.encode(), salt=sal, n=2**14, r=8, p=5, dklen=32)


def _proteger(senha: str) -> str:
    sal = secrets.token_bytes(16)
    return f"{sal.hex()}${_derivar(senha, sal).hex()}"


def _confere(senha: str, guardada: str) -> bool:
    sal, chave = guardada.split("$")
    return hmac.compare_digest(_derivar(senha, bytes.fromhex(sal)).hex(), chave)


# Gasta o mesmo tempo quando o usuário não existe
_FALSA = f"{'00' * 16}${'00' * 32}"


def _normalizar(login: str) -> str:
    return login.strip().lower()


def eh_master(login: str) -> bool:
    return _normalizar(login) == MASTER


def _validar_login(login: str) -> str:
    login = _normalizar(login)
    if not _LOGIN_OK.fullmatch(login):
        raise Erro("O usuário precisa ter de 3 a 60 letras sem acento, números, ponto, hífen ou @.")
    return login


def _validar_senha(senha: str) -> None:
    if not _SENHA_OK.fullmatch(senha):
        raise Erro("O PIN precisa ter 6 números.")
    passos = {int(b) - int(a) for a, b in zip(senha, senha[1:])}
    if passos in ({0}, {1}, {-1}):
        raise Erro("Esse PIN é fácil demais. Evite números iguais ou em sequência, como 111111 e 123456.")


def _contar_tentativa(chave: str) -> None:
    """Conta antes de conferir a senha, para pedidos simultâneos não furarem o limite."""
    agora = time.monotonic()
    with _trava:
        if len(_falhas) > 2000:
            for k in [k for k, v in _falhas.items() if agora - v[-1] > JANELA_FALHAS_S]:
                del _falhas[k]
        recentes = [t for t in _falhas[chave] if agora - t < JANELA_FALHAS_S]
        if len(recentes) >= MAX_FALHAS:
            _falhas[chave] = recentes
            raise MuitasTentativas("Muitas tentativas. Aguarde 15 minutos e tente de novo.")
        _falhas[chave] = recentes + [agora]


def _limpar_tentativas(chave: str) -> None:
    with _trava:
        _falhas.pop(chave, None)


# ─── Primeiro acesso ──────────────────────────────────────────────────────────

_codigo_instalacao = secrets.token_hex(4).upper()


def nenhum() -> bool:
    with closing(db.get_connection()) as c:
        return c.execute("SELECT 1 FROM usuarios LIMIT 1").fetchone() is None


def avisar_codigo() -> None:
    """Só no terminal do servidor: não vai para a página de Logs."""
    if nenhum():
        print(f"\n>>> Código para criar o primeiro usuário: {_codigo_instalacao}\n", flush=True)


def criar_primeiro(codigo: str, senha: str) -> int:
    """O primeiro usuário é sempre o master."""
    _contar_tentativa("codigo de instalacao")
    if not hmac.compare_digest(codigo.strip().upper().encode(), _codigo_instalacao.encode()):
        raise Erro("Código de instalação incorreto.")
    _limpar_tentativas("codigo de instalacao")
    login = _validar_login(MASTER)
    _validar_senha(senha)
    with closing(db.get_connection()) as c, c:
        cur = c.execute(
            "INSERT INTO usuarios (login, senha) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM usuarios)",
            (login, _proteger(senha)))
        if not cur.rowcount:
            raise Erro("O primeiro usuário já foi criado. Entre com ele.")
        return cur.lastrowid


# ─── Usuários ─────────────────────────────────────────────────────────────────

def listar() -> list:
    with closing(db.get_connection()) as c:
        return [{**r, "master": eh_master(r["login"])}
                for r in map(dict, c.execute("SELECT id, login, criado_em, ultimo_acesso FROM usuarios ORDER BY login"))]


def criar(login: str, senha: str, permitir_master: bool = False) -> int:
    """O nome do master só pode ser criado pelo terminal do servidor."""
    login = _validar_login(login)
    if eh_master(login) and not permitir_master:
        raise Erro("Esse nome é reservado.")
    _validar_senha(senha)
    try:
        with closing(db.get_connection()) as c, c:
            return c.execute("INSERT INTO usuarios (login, senha) VALUES (?, ?)", (login, _proteger(senha))).lastrowid
    except sqlite3.IntegrityError:
        raise Erro("Já existe um usuário com esse nome.")


def trocar_senha(usuario_id: int, nova: str, manter_sessao: Optional[str] = None) -> None:
    """Troca a senha e encerra as sessões abertas, menos a informada."""
    with closing(db.get_connection()) as c:
        u = c.execute("SELECT login FROM usuarios WHERE id = ?", (usuario_id,)).fetchone()
    if not u:
        raise Erro("Usuário não encontrado.")
    _validar_senha(nova)
    protegida = _proteger(nova)
    with closing(db.get_connection()) as c, c:
        c.execute("UPDATE usuarios SET senha = ? WHERE id = ?", (protegida, usuario_id))
        c.execute("DELETE FROM sessoes WHERE usuario_id = ? AND codigo <> ?",
                  (usuario_id, _hash(manter_sessao) if manter_sessao else ""))
    _limpar_tentativas(u["login"])


def excluir(usuario_id: int) -> None:
    with closing(db.get_connection()) as c, c:
        cur = c.execute("DELETE FROM usuarios WHERE id = ? AND (SELECT COUNT(*) FROM usuarios) > 1", (usuario_id,))
        if not cur.rowcount:
            raise Erro("Usuário não encontrado, ou é o único que resta.")


# ─── Login e sessões ──────────────────────────────────────────────────────────

def _hash(codigo: str) -> str:
    return hashlib.sha256(codigo.encode()).hexdigest()


def conferir(login: str, senha: str) -> Optional[dict]:
    """Devolve o usuário se a senha estiver certa."""
    login = _normalizar(login)[:60]
    _contar_tentativa(login)
    with closing(db.get_connection()) as c:
        u = c.execute("SELECT id, login, senha FROM usuarios WHERE login = ?", (login,)).fetchone()
    certa = len(senha) <= SENHA_MAX and _confere(senha, u["senha"] if u else _FALSA)
    if not (u and certa):
        return None
    _limpar_tentativas(login)
    return {"id": u["id"], "login": u["login"]}


def abrir_sessao(usuario_id: int) -> str:
    codigo = secrets.token_urlsafe(32)
    agora = int(time.time())
    with closing(db.get_connection()) as c, c:
        c.execute("DELETE FROM sessoes WHERE expira_em < ?", (agora,))
        c.execute("INSERT INTO sessoes VALUES (?, ?, ?)", (_hash(codigo), usuario_id, agora + DURACAO_SESSAO_S))
        c.execute("UPDATE usuarios SET ultimo_acesso = datetime('now','localtime') WHERE id = ?", (usuario_id,))
    return codigo


def da_sessao(codigo: Optional[str]) -> Optional[dict]:
    if not codigo:
        return None
    with closing(db.get_connection()) as c:
        u = c.execute(
            "SELECT u.id, u.login FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id "
            "WHERE s.codigo = ? AND s.expira_em > ?", (_hash(codigo), int(time.time()))).fetchone()
    return {**dict(u), "master": eh_master(u["login"])} if u else None


def fechar_sessao(codigo: Optional[str]) -> None:
    if codigo:
        with closing(db.get_connection()) as c, c:
            c.execute("DELETE FROM sessoes WHERE codigo = ?", (_hash(codigo),))


# ─── Terminal ─────────────────────────────────────────────────────────────────

def _terminal(args: list) -> None:
    from getpass import getpass

    db.init_db()
    init_schema()
    if args == ["listar"]:
        for u in listar():
            print(f"{u['login']:30} último acesso: {u['ultimo_acesso'] or 'nunca'}")
    elif len(args) == 2 and args[0] in ("criar", "senha"):
        senha = getpass("PIN novo: ")
        if senha != getpass("Repita o PIN: "):
            raise Erro("Os PINs não são iguais.")
        if args[0] == "criar":
            criar(args[1], senha, permitir_master=True)
        else:
            alvo = next((u for u in listar() if u["login"] == _normalizar(args[1])), None)
            if not alvo:
                raise Erro("Usuário não encontrado.")
            trocar_senha(alvo["id"], senha)
        print("Pronto.")
    else:
        print(__doc__)


if __name__ == "__main__":
    try:
        _terminal(sys.argv[1:])
    except Erro as e:
        sys.exit(str(e))
