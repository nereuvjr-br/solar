"""
telegram_notifier.py — Envio de alertas via Telegram Bot API.

Fluxo:
  1. Cada alerta gerado pelo collector é avaliado por send_if_needed().
  2. Um cooldown por alert_id evita spam (padrão: 30 min por tipo de alerta).
  3. Ao resolver um alerta que foi enviado, envia mensagem de recuperação. Se o Telegram estiver
     fora do ar, mandar_voltas() tenta de novo a cada minuto.
  4. Resumo diário enviado automaticamente às 20h.

Configuração necessária em config.py:
  TELEGRAM_ENABLED   = True
  TELEGRAM_BOT_TOKEN = "123456:ABC-..."   # Token do BotFather
  TELEGRAM_CHAT_ID   = "-100xxxxxxxxxx"   # ID do grupo/canal ou usuário
  TELEGRAM_COOLDOWN_S = 1800              # 30 min entre alertas iguais
"""

import json
import logging
import re
import time
import requests as _requests
from contextlib import closing
from datetime import datetime
from typing import Optional

import config
import db

logger = logging.getLogger("telegram")

# ── Estado interno ────────────────────────────────────────────────────────────
# Quantas mensagens manter no canal
_KEEP_LAST = 3
# _last_sent, _active_alerts e _message_ids são carregados do banco abaixo (após as funções de persistência)

# Chaves usadas para persistir estado na tabela configuracoes
_MSG_IDS_KEY  = "_telegram_message_ids"
_LAST_SENT_KEY = "_telegram_last_sent"


def _load_last_sent() -> dict[str, float]:
    """Carrega o dicionário de cooldowns persistido no banco."""
    try:
        conn = db.get_connection()
        row = conn.execute(
            "SELECT valor FROM configuracoes WHERE chave = ?", (_LAST_SENT_KEY,)
        ).fetchone()
        conn.close()
        if row:
            return {k: float(v) for k, v in json.loads(row[0]).items()}
    except Exception as e:
        logger.debug("Telegram: erro ao carregar last_sent do banco: %s", e)
    return {}


def _save_last_sent(alert_id: str, quando: float) -> None:
    """Persiste o cooldown deste alerta. Só mexe nele: o collector e a API dividem a mesma linha do banco."""
    try:
        with closing(db.get_connection()) as conn, conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT valor FROM configuracoes WHERE chave = ?", (_LAST_SENT_KEY,)).fetchone()
            conn.execute(
                """
                INSERT INTO configuracoes (chave, valor) VALUES (?, ?)
                ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor
                """,
                (_LAST_SENT_KEY, json.dumps({**(json.loads(row[0]) if row else {}), alert_id: quando})),
            )
    except Exception as e:
        logger.debug("Telegram: erro ao salvar last_sent no banco: %s", e)


def _load_active() -> set[str]:
    """Alertas que já tinham sido enviados e continuam abertos (o programa pode ter reiniciado no meio)."""
    try:
        return db.alertas_ativos() & _last_sent.keys()
    except Exception as e:
        logger.debug("Telegram: erro ao carregar alertas ativos do banco: %s", e)
        return set()


def _load_message_ids() -> list[int]:
    """Carrega a fila de message_ids persistida no banco."""
    try:
        conn = db.get_connection()
        row = conn.execute(
            "SELECT valor FROM configuracoes WHERE chave = ?", (_MSG_IDS_KEY,)
        ).fetchone()
        conn.close()
        if row:
            return json.loads(row[0])
    except Exception as e:
        logger.debug("Telegram: erro ao carregar message_ids do banco: %s", e)
    return []


def _save_message_ids(ids: list[int]) -> None:
    """Persiste a fila de message_ids no banco (upsert)."""
    try:
        conn = db.get_connection()
        conn.execute(
            """
            INSERT INTO configuracoes (chave, valor) VALUES (?, ?)
            ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor
            """,
            (_MSG_IDS_KEY, json.dumps(ids)),
        )
        conn.commit()
        conn.close()
    except Exception as e:
        logger.debug("Telegram: erro ao salvar message_ids no banco: %s", e)


# Carrega os estados persistidos ao importar o módulo
_last_sent: dict[str, float] = _load_last_sent()
_message_ids: list[int] = _load_message_ids()
# Alertas enviados que ainda não tiveram a mensagem de recuperação, e a gravidade de cada envio
_active_alerts: set[str] = _load_active()
_sent_severity: dict[str, str] = {}
# Mensagens de recuperação que ainda não saíram, e a hora a partir da qual vale tentar de novo
_voltas: dict[str, str] = {}
_tentar_volta_em = 0.0


# ── Emojis por severidade ─────────────────────────────────────────────────────
_EMOJI = {
    "critical": "🔴",
    "warning":  "🟡",
    "info":     "🔵",
    "ok":       "🟢",
}


def _build_message(alert_id: str, severity: str, title: str, message: str) -> str:
    emoji = _EMOJI.get(severity, "⚪")
    label = {"critical": "CRÍTICO", "warning": "ATENÇÃO", "info": "INFO"}.get(severity, severity.upper())
    ts = datetime.now().strftime("%d/%m %H:%M")
    lines = [f"{emoji} *{title}*", f"_{label}_", ""]
    # Um "_" ou "*" solto no texto (nome de índice, de arquivo) faz o Telegram recusar a mensagem inteira
    lines.append(re.sub(r"([_*`\[])", r"\\\1", message.strip()))
    lines.append(f"\n🕐 {ts}")
    return "\n".join(lines)


def _build_recovery_message(alert_id: str, title: str) -> str:
    ts = datetime.now().strftime("%d/%m %H:%M")
    return (
        f"✅ *{title}*\n"
        f"_RESOLVIDO_\n"
        f"\n"
        f"O sistema voltou ao normal automaticamente.\n"
        f"\n🕐 {ts}"
    )


def _delete_message(token: str, chat_id: str, message_id: int) -> None:
    """Apaga uma mensagem do chat pelo ID."""
    try:
        _requests.post(
            f"https://api.telegram.org/bot{token}/deleteMessage",
            json={"chat_id": chat_id, "message_id": message_id},
            timeout=5,
        )
    except Exception as e:
        logger.debug("Telegram: erro ao apagar msg %d: %s", message_id, e)


def _prune_old_messages(token: str, chat_id: str) -> None:
    """Apaga mensagens antigas, mantendo apenas as últimas _KEEP_LAST."""
    while len(_message_ids) > _KEEP_LAST:
        old_id = _message_ids.pop(0)
        _delete_message(token, chat_id, old_id)
        logger.debug("Telegram: mensagem %d apagada (limpeza automática)", old_id)


def _send_async(text: str, bot_token: str, chat_id: str) -> bool:
    """Envia mensagem via Telegram Bot API (síncrono via requests)."""
    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    payload = {
        "chat_id": chat_id,
        "text": text,
        "parse_mode": "Markdown",
        "disable_web_page_preview": True,
    }
    try:
        resp = _requests.post(url, json=payload, timeout=10)
        if resp.status_code == 200:
            logger.info("Telegram: mensagem enviada [200]")
            return True
        else:
            logger.warning("Telegram: falha HTTP %s — %s", resp.status_code, resp.text)
            return False
    except Exception as e:
        logger.error("Telegram: erro ao enviar mensagem: %s", e)
        return False


def send_message(text: str, bot_token: Optional[str] = None, chat_id: Optional[str] = None) -> bool:
    """
    Envia uma mensagem arbitrária via Telegram (síncrono).
    Usa as credenciais de config.py se não fornecidas.
    Registra o message_id e apaga mensagens antigas (mantém só as últimas _KEEP_LAST).
    """
    token = bot_token or getattr(config, "TELEGRAM_BOT_TOKEN", "")
    cid   = chat_id  or getattr(config, "TELEGRAM_CHAT_ID", "")

    if not token or not cid:
        logger.warning("Telegram: BOT_TOKEN ou CHAT_ID não configurados.")
        return False

    url = f"https://api.telegram.org/bot{token}/sendMessage"
    payload = {
        "chat_id": cid,
        "text": text,
        "parse_mode": "Markdown",
        "disable_web_page_preview": True,
    }
    try:
        resp = _requests.post(url, json=payload, timeout=10)
        if resp.status_code == 200:
            data = resp.json()
            msg_id = data.get("result", {}).get("message_id")
            if msg_id:
                _message_ids.append(msg_id)
                _prune_old_messages(token, cid)
                _save_message_ids(_message_ids)
            logger.info("Telegram: mensagem enviada (id=%s)", msg_id)
            return True
        logger.warning("Telegram: falha HTTP %s — %s", resp.status_code, resp.text)
        return False
    except Exception as e:
        logger.error("Telegram: erro ao enviar mensagem: %s", e)
        return False


def send_if_needed(
    alert_id: str,
    severity: str,
    title: str,
    message: str,
    cooldown_s: Optional[int] = None,
    continua: bool = False,
) -> None:
    """
    Envia alerta apenas se:
    - Telegram está habilitado (config.TELEGRAM_ENABLED)
    - O alerta não foi enviado recentemente (cooldown), ou ficou mais grave
    Registra o alerta como ativo para detectar recuperação posterior.
    Salva o alerta no banco de dados independentemente do cooldown (`continua`: ver db.inserir_alerta).
    Se não conseguir salvar (ex.: disco cheio), o envio é tentado mesmo assim.
    """
    try:
        db.inserir_alerta(alert_id, severity, title, message, continua)
    except Exception as exc:
        logger.error("Erro ao salvar alerta no banco: %s: %r", type(exc).__name__, exc)

    _voltas.pop(alert_id, None)  # o problema voltou: dizer que passou não vale mais
    if not getattr(config, "TELEGRAM_ENABLED", False):
        return

    cd = cooldown_s if cooldown_s is not None else getattr(config, "TELEGRAM_COOLDOWN_S", 1800)
    now = time.time()
    last = _last_sent.get(alert_id, 0)
    piorou = db.PESO.get(severity, 0) > db.PESO.get(_sent_severity.get(alert_id, "critical"), 0)

    if piorou or (now - last) >= cd:
        text = _build_message(alert_id, severity, title, message)
        if send_message(text):
            _last_sent[alert_id] = now
            _sent_severity[alert_id] = severity
            _save_last_sent(alert_id, now)
            _active_alerts.add(alert_id)
    else:
        logger.debug("Telegram: alerta '%s' em cooldown (%ds restantes)", alert_id, int(cd - (now - last)))


def resolve_if_active(alert_id: str, title: str, avisar: bool = True) -> bool:
    """
    Marca o alerta no banco de dados como resolvido e, se ele tinha sido enviado, envia mensagem de recuperação.
    Chamado quando a condição de alerta deixa de existir. O cooldown continua valendo: se o problema
    voltar logo em seguida, é o mesmo caso e não uma mensagem nova.
    Com avisar=False, só encerra (outro alerta tomou o lugar deste). Retorna False se o banco não respondeu;
    se foi o Telegram que não respondeu, o alerta está encerrado e a mensagem fica com mandar_voltas().
    """
    salvo = True
    try:
        db.resolver_alerta(alert_id)
    except Exception as exc:
        salvo = False
        logger.error("Erro ao resolver alerta no banco: %s: %r", type(exc).__name__, exc)

    if not avisar:
        _active_alerts.discard(alert_id)
        _voltas.pop(alert_id, None)
    elif getattr(config, "TELEGRAM_ENABLED", False) and alert_id in _active_alerts:
        _voltas.setdefault(alert_id, _build_recovery_message(alert_id, title))  # já com a hora em que acabou
        mandar_voltas()
    return salvo


def mandar_voltas() -> None:
    """
    Envia as mensagens de recuperação que faltam. O coletor e o vigia da API chamam o tempo todo; depois de uma
    falha espera 1 minuto, porque cada tentativa pode prender quem chamou por 10 s.
    """
    global _tentar_volta_em
    if not getattr(config, "TELEGRAM_ENABLED", False):
        return
    for alert_id, text in list(_voltas.items()):
        if time.time() < _tentar_volta_em:
            return
        if send_message(text):
            del _voltas[alert_id]
            _active_alerts.discard(alert_id)
            logger.info("Telegram: recuperação enviada para '%s'", alert_id)
        else:
            _tentar_volta_em = time.time() + 60


def send_daily_summary(e_dia: float, p_pico: float, temp_max: float, horas_sol: float) -> None:
    """
    Envia resumo diário de geração. Deve ser chamado uma vez por dia (~20h).
    """
    if not getattr(config, "TELEGRAM_ENABLED", False):
        return

    dia = datetime.now().strftime("%d/%m/%Y")
    # Barra de progresso visual (potência nominal do inversor)
    uso = p_pico / config.USINA_INVERSOR_W
    pct = min(int(uso * 10), 10)
    barra = "█" * pct + "░" * (10 - pct)
    text = (
        f"☀️ *Resumo do Dia — {dia}*\n"
        f"━━━━━━━━━━━━━━━━━━━━\n"
        f"⚡ Energia gerada:  *{e_dia:.2f} kWh*\n"
        f"🔝 Pico de potência: *{p_pico:,.0f} W*\n"
        f"   `{barra}` {int(uso * 100)}%\n"
        f"🌡 Temperatura máx.: *{temp_max:.1f} °C*\n"
        f"🕐 Horas com sol:   *{horas_sol:.1f} h*\n"
        f"━━━━━━━━━━━━━━━━━━━━\n"
        f"_SolarBridge · {datetime.now().strftime('%H:%M')}_"
    )
    send_message(text)
