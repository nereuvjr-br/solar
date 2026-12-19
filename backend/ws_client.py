"""
ws_client.py — Cliente WebSocket do Raspberry Pi.

Responsabilidade:
  Conectar ao servidor WebSocket na nuvem e enviar cada novo registro
  de telemetria em tempo real, logo após o Collector gravá-lo no banco.

Comunicação com o Collector:
  O Collector sinaliza novos dados colocando-os em uma asyncio.Queue
  compartilhada (`_queue`). O ws_client consome essa fila e faz o push
  para a nuvem — desacoplando totalmente a coleta da transmissão.

Resiliência:
  - Reconecta automaticamente ao servidor WS se a conexão cair.
  - Enquanto offline, os dados continuam sendo coletados e gravados
    localmente no SQLite — nada é perdido.
  - Backoff exponencial nas tentativas de reconexão (máx. 60 s).

Protocolo:
  Mensagens JSON com envelope padrão:
  {
    "type":    "telemetry",
    "device":  "<LOGGER_SN>",
    "payload": { ...campos da telemetria... }
  }

  O servidor pode responder com:
  { "type": "ack" }           → confirmação normal
  { "type": "ping" }          → keepalive (respondemos com pong)
"""

import asyncio
import json
import logging
import time
from datetime import datetime
from typing import Any, Dict, Optional

import websockets  # type: ignore
from websockets.exceptions import (
    ConnectionClosedError,
    ConnectionClosedOK,
    InvalidURI,
    WebSocketException,
)

from config import LOGGER_SN, WS_SERVER_URL, WS_SECRET_TOKEN

logger = logging.getLogger("ws_client")

# Fila assíncrona compartilhada com o Collector (via bridge síncrono abaixo)
_queue: asyncio.Queue = asyncio.Queue(maxsize=500)

# Evento para sinalizar ao loop externo que o cliente está pronto
_loop: Optional[asyncio.AbstractEventLoop] = None


# ─── Bridge síncrono → assíncrono ────────────────────────────────────────────

def enqueue(dados: Dict[str, Any]) -> None:
    """
    Chamada pelo Collector (thread síncrona) para enfileirar dados.
    Thread-safe: usa call_soon_threadsafe para injetar na event loop.
    Se a fila estiver cheia (> 500 itens), descarta o mais antigo.
    """
    global _loop
    if _loop is None or not _loop.is_running():
        return  # WS client ainda não iniciou — dados apenas ficam no SQLite

    # O horário vai junto para a tela saber a idade da leitura, mesmo se ela esperar na fila
    mensagem = {**dados, "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S")}

    async def _put():
        if _queue.full():
            try:
                _queue.get_nowait()  # Descarta o item mais antigo
            except asyncio.QueueEmpty:
                pass
        await _queue.put(mensagem)

    _loop.call_soon_threadsafe(lambda: asyncio.ensure_future(_put()))


# ─── Lógica de envio ─────────────────────────────────────────────────────────

def _build_message(dados: Dict[str, Any]) -> str:
    """Serializa o payload no envelope JSON padrão."""
    return json.dumps(
        {
            "type":    "telemetry",
            "device":  str(LOGGER_SN),
            "token":   WS_SECRET_TOKEN,   # Autenticação simples por token
            "payload": dados,
        },
        ensure_ascii=False,
    )


async def _send_loop(ws) -> None:
    """
    Consome a fila e envia mensagens para o servidor WS.
    Trata pings do servidor respondendo com pong.
    """
    while True:
        dados = await _queue.get()
        try:
            msg = _build_message(dados)
            await ws.send(msg)
            logger.debug("→ Enviado: %d bytes", len(msg))

            # Aguarda ACK ou ping com timeout de 5 s
            try:
                resposta = await asyncio.wait_for(ws.recv(), timeout=5.0)
                resp_obj = json.loads(resposta)
                if resp_obj.get("type") == "ping":
                    await ws.send(json.dumps({"type": "pong"}))
                # ack é ignorado silenciosamente
            except asyncio.TimeoutError:
                pass  # Servidor sem ACK — normal em alta frequência

        except (ConnectionClosedError, ConnectionClosedOK):
            # Reconecta — recoloca o item na fila para não perdê-lo
            await _queue.put(dados)
            raise
        finally:
            _queue.task_done()


# ─── Loop de conexão com backoff exponencial ─────────────────────────────────

async def _connect_loop() -> None:
    """
    Mantém a conexão WebSocket ativa indefinidamente.
    Reconecta com backoff exponencial (1s → 2s → 4s → ... → 60s).
    """
    backoff = 1
    while True:
        try:
            logger.info("Conectando ao servidor WS: %s", WS_SERVER_URL)
            async with websockets.connect(
                WS_SERVER_URL,
                ping_interval=20,    # Keepalive automático a cada 20 s
                ping_timeout=10,
                close_timeout=5,
            ) as ws:
                logger.info("✓ Conexão WebSocket estabelecida.")
                backoff = 1  # Reset do backoff após conexão bem-sucedida
                await _send_loop(ws)

        except (ConnectionClosedError, ConnectionClosedOK):
            logger.warning("Conexão WS encerrada — reconectando em %ds...", backoff)
        except (OSError, WebSocketException, InvalidURI) as exc:
            logger.warning("Falha WS (%s: %s) — tentando em %ds...",
                           type(exc).__name__, exc, backoff)
        except Exception as exc:
            logger.error("Erro inesperado no WS client: %s", exc, exc_info=True)

        await asyncio.sleep(backoff)
        backoff = min(backoff * 2, 60)  # Backoff exponencial, máx. 60 s


# ─── Entrypoint (processo independente) ──────────────────────────────────────

def run() -> None:
    """
    Inicia o cliente WebSocket em sua própria event loop.
    Deve ser executado em uma thread separada a partir do collector,
    ou como processo independente via systemd.
    """
    global _loop
    _loop = asyncio.new_event_loop()
    asyncio.set_event_loop(_loop)
    logger.info("WS Client iniciado — alvo: %s", WS_SERVER_URL)
    try:
        _loop.run_until_complete(_connect_loop())
    finally:
        _loop.close()


if __name__ == "__main__":
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )
    run()
