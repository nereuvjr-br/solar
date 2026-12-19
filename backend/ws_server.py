"""
ws_server.py — Servidor WebSocket na nuvem (Deye Bridge Cloud).

Responsabilidades:
  1. Receber os dados de telemetria enviados pelo RPi (ws_client.py).
  2. Autenticar a conexão por token.
  3. Distribuir cada mensagem recebida para todos os clientes dashboard
     conectados (ex: browser com Next.js via hook useWebSocket).
  4. Responder com ACK para o RPi confirmar a entrega.
  5. Manter keepalive via ping/pong.

Arquitetura (fan-out):
  ┌──────────┐   push (JSON)   ┌─────────────────┐   broadcast   ┌──────────────┐
  │ RPi      │ ──────────────▶ │  ws_server.py   │ ────────────▶ │ Next.js      │
  │ (device) │                 │  /ws/device     │               │ /ws/dashboard│
  └──────────┘                 └─────────────────┘               └──────────────┘

Rotas WebSocket:
  ws://<host>:8765/ws/device      → RPi envia telemetria
  ws://<host>:8765/ws/dashboard   → Dashboards recebem broadcast

Execução:
  python ws_server.py
  ou via Docker / systemd (ver README).
"""

import asyncio
import json
import logging
import os
from typing import Set

import websockets  # type: ignore
from websockets.server import WebSocketServerProtocol
from websockets.exceptions import ConnectionClosedError, ConnectionClosedOK
import log_manager

# ─── Configuração ─────────────────────────────────────────────────────────────
WS_HOST         = os.getenv("WS_HOST", "0.0.0.0")
WS_PORT         = int(os.getenv("WS_PORT", "8765"))
# Token deve ser o mesmo definido em config.py no RPi
EXPECTED_TOKEN  = os.getenv("WS_SECRET_TOKEN", "meu-token-secreto")

# ─── Logging ──────────────────────────────────────────────────────────────────
log_manager.init_logging()
logger = logging.getLogger("ws_server")

# ─── Estado global ────────────────────────────────────────────────────────────
# Conjunto de clientes dashboard conectados (browser / Next.js)
_dashboards: Set[WebSocketServerProtocol] = set()

# Último dado recebido — enviado imediatamente a novos dashboards que conectem
_last_payload: dict | None = None


# ─── Handler: dispositivo RPi ─────────────────────────────────────────────────

async def handle_device(ws: WebSocketServerProtocol) -> None:
    """
    Recebe mensagens de telemetria do RPi e faz broadcast para os dashboards.
    Autentica cada mensagem pelo campo `token`.
    """
    global _last_payload
    remote = ws.remote_address
    logger.info("[device] Conectado: %s", remote)

    try:
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                logger.warning("[device] JSON inválido recebido de %s", remote)
                continue

            # ── Autenticação por token ────────────────────────────────────────
            if msg.get("token") != EXPECTED_TOKEN:
                logger.warning("[device] Token inválido de %s — ignorando.", remote)
                await ws.send(json.dumps({"type": "error", "detail": "unauthorized"}))
                continue

            msg_type = msg.get("type")

            if msg_type == "telemetry":
                payload = msg.get("payload", {})
                device  = msg.get("device", "unknown")
                _last_payload = payload

                logger.debug(
                    "[device] %s → P=%dW | E_dia=%.2fkWh | Temp=%.1f°C",
                    device,
                    payload.get("p_ativa_total", 0),
                    payload.get("e_dia", 0),
                    payload.get("temp_inversor", 0),
                )

                # Confirma recebimento para o RPi
                await ws.send(json.dumps({"type": "ack"}))

                # Broadcast para todos os dashboards conectados
                await _broadcast(payload, device)

            elif msg_type == "pong":
                pass  # Resposta ao keepalive — sem ação necessária

            else:
                logger.debug("[device] Tipo desconhecido: %s", msg_type)

    except (ConnectionClosedError, ConnectionClosedOK):
        logger.info("[device] Desconectado: %s", remote)
    except Exception as exc:
        logger.error("[device] Erro: %s", exc, exc_info=True)


# ─── Handler: dashboard (browser / Next.js) ──────────────────────────────────

async def handle_dashboard(ws: WebSocketServerProtocol) -> None:
    """
    Mantém a conexão com clientes dashboard.
    Ao conectar, envia o último dado recebido imediatamente (estado inicial).
    """
    remote = ws.remote_address
    _dashboards.add(ws)
    logger.info("[dashboard] Conectado: %s — total: %d", remote, len(_dashboards))

    try:
        # Envia snapshot imediato se já houver dados
        if _last_payload:
            await ws.send(json.dumps({
                "type":    "telemetry",
                "payload": _last_payload,
            }))

        # Mantém a conexão viva aguardando mensagens (ou fechamento)
        async for _ in ws:
            pass  # Dashboards são apenas consumidores — ignoramos mensagens deles

    except (ConnectionClosedError, ConnectionClosedOK):
        pass
    finally:
        _dashboards.discard(ws)
        logger.info("[dashboard] Desconectado: %s — total: %d", remote, len(_dashboards))


# ─── Fan-out para dashboards ──────────────────────────────────────────────────

async def _broadcast(payload: dict, device: str) -> None:
    """Envia o payload para todos os dashboards conectados em paralelo."""
    if not _dashboards:
        return

    mensagem = json.dumps({
        "type":    "telemetry",
        "device":  device,
        "payload": payload,
    })

    # Envia para todos e captura falhas individuais sem derrubar o broadcast
    resultados = await asyncio.gather(
        *[ws.send(mensagem) for ws in set(_dashboards)],
        return_exceptions=True,
    )

    erros = sum(1 for r in resultados if isinstance(r, Exception))
    if erros:
        logger.debug("[broadcast] %d/%d envios falharam.", erros, len(resultados))


# ─── Roteamento de conexões ───────────────────────────────────────────────────

async def router(ws: WebSocketServerProtocol) -> None:
    """Roteia conexões WS pela URL path."""
    # Nas versões recentes do websockets, o path é obtido do request
    path = ws.request.path
    if path == "/ws/device":
        await handle_device(ws)
    elif path == "/ws/dashboard":
        await handle_dashboard(ws)
    else:
        logger.warning("Path desconhecida: %s — encerrando conexão.", path)
        await ws.close(code=4004, reason="Unknown path")


# ─── Entrypoint ───────────────────────────────────────────────────────────────

async def main() -> None:
    logger.info("Servidor WS iniciando em ws://%s:%d", WS_HOST, WS_PORT)
    logger.info("  /ws/device    → RPi (produtor)")
    logger.info("  /ws/dashboard → Dashboards (consumidores)")

    async with websockets.serve(
        router,
        WS_HOST,
        WS_PORT,
        ping_interval=20,
        ping_timeout=10,
    ):
        logger.info("✓ Servidor WS pronto.")
        await asyncio.Future()  # Roda indefinidamente


if __name__ == "__main__":
    asyncio.run(main())
