"""
telegram_notifier.py — Envio de alertas via Telegram Bot API.

Fluxo:
  1. Cada alerta gerado pelo collector é avaliado por send_if_needed().
  2. Um cooldown por alert_id evita spam (padrão: 30 min por tipo de alerta).
  3. Ao resolver um alerta (flag resolved=True), envia mensagem de recuperação.
  4. Resumo diário enviado automaticamente às 20h.

Configuração necessária em config.py:
  TELEGRAM_ENABLED   = True
  TELEGRAM_BOT_TOKEN = "123456:ABC-..."   # Token do BotFather
  TELEGRAM_CHAT_ID   = "-100xxxxxxxxxx"   # ID do grupo/canal ou usuário
  TELEGRAM_COOLDOWN_S = 1800              # 30 min entre alertas iguais
"""

import json
import logging
import time
import requests as _requests
from datetime import datetime
from typing import Optional

import config
import db

logger = logging.getLogger("telegram")

# ── Estado interno ────────────────────────────────────────────────────────────
# Rastreia alertas que estavam ativos para detectar recuperação
_active_alerts: set[str] = set()
# Quantas mensagens manter no canal
_KEEP_LAST = 3
# _last_sent e _message_ids são carregados do banco abaixo (após as funções de persistência)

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


def _save_last_sent(data: dict[str, float]) -> None:
    """Persiste o dicionário de cooldowns no banco (upsert)."""
    try:
        conn = db.get_connection()
        conn.execute(
            """
            INSERT INTO configuracoes (chave, valor) VALUES (?, ?)
            ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor
            """,
            (_LAST_SENT_KEY, json.dumps(data)),
        )
        conn.commit()
        conn.close()
    except Exception as e:
        logger.debug("Telegram: erro ao salvar last_sent no banco: %s", e)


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
    for line in message.strip().split("\n"):
        lines.append(line)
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
) -> None:
    """
    Envia alerta apenas se:
    - Telegram está habilitado (config.TELEGRAM_ENABLED)
    - O alerta não foi enviado recentemente (cooldown)
    Registra o alerta como ativo para detectar recuperação posterior.
    Salva o alerta no banco de dados independentemente do cooldown.
    """
    # Persiste no banco de dados sempre (independente de cooldown ou Telegram)
    try:
        db.inserir_alerta(alert_id, severity, title, message)
    except Exception as exc:
        logger.error("Erro ao salvar alerta no banco: %s", exc)

    if not getattr(config, "TELEGRAM_ENABLED", False):
        return

    cd = cooldown_s if cooldown_s is not None else getattr(config, "TELEGRAM_COOLDOWN_S", 1800)
    now = time.time()
    last = _last_sent.get(alert_id, 0)

    if (now - last) >= cd:
        text = _build_message(alert_id, severity, title, message)
        if send_message(text):
            _last_sent[alert_id] = now
            _save_last_sent(_last_sent)
            _active_alerts.add(alert_id)
    else:
        remaining = int(cd - (now - last))
        logger.debug("Telegram: alerta '%s' em cooldown (%ds restantes)", alert_id, remaining)
        _active_alerts.add(alert_id)  # ainda ativo, mesmo sem reenvio


def resolve_if_active(alert_id: str, title: str) -> None:
    """
    Se o alerta estava ativo, envia mensagem de recuperação.
    Chamado quando a condição de alerta deixa de existir.
    Marca o alerta no banco de dados como resolvido.
    """
    # Resolve no banco de dados sempre
    try:
        db.resolver_alerta(alert_id)
    except Exception as exc:
        logger.error("Erro ao resolver alerta no banco: %s", exc)

    if not getattr(config, "TELEGRAM_ENABLED", False):
        return

    if alert_id in _active_alerts:
        text = _build_recovery_message(alert_id, title)
        if send_message(text):
            _active_alerts.discard(alert_id)
            # Reset cooldown para que o próximo disparo seja imediato
            _last_sent.pop(alert_id, None)
            logger.info("Telegram: recuperação enviada para '%s'", alert_id)


def send_daily_summary(e_dia: float, p_pico: float, temp_max: float, horas_sol: float) -> None:
    """
    Envia resumo diário de geração. Deve ser chamado uma vez por dia (~20h).
    """
    if not getattr(config, "TELEGRAM_ENABLED", False):
        return

    dia = datetime.now().strftime("%d/%m/%Y")
    # Barra de progresso visual (0–10 kW)
    pct = min(int((p_pico / 10000) * 10), 10)
    barra = "█" * pct + "░" * (10 - pct)
    text = (
        f"☀️ *Resumo do Dia — {dia}*\n"
        f"━━━━━━━━━━━━━━━━━━━━\n"
        f"⚡ Energia gerada:  *{e_dia:.2f} kWh*\n"
        f"🔝 Pico de potência: *{p_pico:,.0f} W*\n"
        f"   `{barra}` {int((p_pico/10000)*100)}%\n"
        f"🌡 Temperatura máx.: *{temp_max:.1f} °C*\n"
        f"🕐 Horas com sol:   *{horas_sol:.1f} h*\n"
        f"━━━━━━━━━━━━━━━━━━━━\n"
        f"_SolarBridge · {datetime.now().strftime('%H:%M')}_"
    )
    send_message(text)
