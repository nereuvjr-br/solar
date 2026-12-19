"""
config.py — Configurações centralizadas do sistema Deye Bridge.

Mapeamento de registradores baseado no Deye SUN-10K-G02P1-EU-AM2 (LSW-3 V5).
Todos os endereços são Input Registers (função Modbus 0x04).

Em produção (Docker), todas as variáveis sensíveis devem ser definidas no
arquivo .env (veja .env.example). Os valores abaixo são apenas fallbacks de
desenvolvimento local.
"""

import os

def _int(key: str, default: int) -> int:
    return int(os.environ.get(key, default))

def _float(key: str, default: float) -> float:
    return float(os.environ.get(key, default))

def _bool(key: str, default: bool) -> bool:
    val = os.environ.get(key)
    if val is None:
        return default
    return val.lower() in ("1", "true", "yes", "on")

def _str(key: str, default: str) -> str:
    return os.environ.get(key, default)

# ─── Datalogger / Inversor ────────────────────────────────────────────────────
INVERTER_IP   = _str ("INVERTER_IP",   "192.168.3.7")
INVERTER_PORT = _int ("INVERTER_PORT", 8899)
LOGGER_SN     = _int ("LOGGER_SN",     2918759510)
MB_SLAVE_ID   = _int ("MB_SLAVE_ID",   1)

# ─── Blocos de leitura Modbus ─────────────────────────────────────────────────
BLOCO_A_START = _int("BLOCO_A_START", 58)
BLOCO_A_COUNT = _int("BLOCO_A_COUNT", 33)
BLOCO_B_START = _int("BLOCO_B_START", 109)
BLOCO_B_COUNT = _int("BLOCO_B_COUNT", 4)
BLOCO_C_START = _int("BLOCO_C_START", 596)
BLOCO_C_COUNT = _int("BLOCO_C_COUNT", 20)

# ─── Mapeamento de Registradores ─────────────────────────────────────────────
REG_STATUS    = _int("REG_STATUS",  59)
REG_TEMP      = _int("REG_TEMP",    90)
REG_E_DIA     = _int("REG_E_DIA",   60)
REG_E_TOTAL   = _int("REG_E_TOTAL", 63)
REG_V_PV1     = _int("REG_V_PV1",   109)
REG_I_PV1     = _int("REG_I_PV1",   110)
REG_V_PV2     = _int("REG_V_PV2",   111)
REG_I_PV2     = _int("REG_I_PV2",   112)
REG_V_L1      = _int("REG_V_L1",    73)
REG_V_L2      = _int("REG_V_L2",    0)
REG_V_L3      = _int("REG_V_L3",    0)
REG_I_L1      = _int("REG_I_L1",    76)
REG_I_L2      = _int("REG_I_L2",    0)
REG_I_L3      = _int("REG_I_L3",    0)
REG_F_GRID    = _int("REG_F_GRID",  79)
# Potência de saída: 32 bits (84 = parte baixa, 85 = alta), em 0,1 W.
# Conferido com o visor do inversor e com V×I em 12 amostras (19/12/2026).
REG_P_TOTAL   = _int("REG_P_TOTAL", 84)
# 0 = sem registrador de FP neste modelo; o coletor calcula P / (V×I).
REG_PF        = _int("REG_PF",      0)

# ─── Coleta ───────────────────────────────────────────────────────────────────
# Leitura do inversor. Os registradores mudam a cada 1,3–1,8 s: abaixo de 2 s os valores se repetem.
INTERVALO_NORMAL_S  = _int("INTERVALO_NORMAL_S",  2)
# Gravação no banco e avaliação de alertas
INTERVALO_BANCO_S   = _int("INTERVALO_BANCO_S",   10)
INTERVALO_NOTURNO_S = _int("INTERVALO_NOTURNO_S", 300)
MARGEM_SOLAR_MIN    = _int("MARGEM_SOLAR_MIN",     30)
MAX_TENTATIVAS_SOCKET = _int("MAX_TENTATIVAS_SOCKET", 3)

HORA_INICIO_SOLAR_FALLBACK = _int("HORA_INICIO_SOLAR_FALLBACK", 5)
HORA_FIM_SOLAR_FALLBACK    = _int("HORA_FIM_SOLAR_FALLBACK",    21)

# ─── Banco de Dados ───────────────────────────────────────────────────────────
DB_PATH = _str("DB_PATH", "solar.db")

# ─── API ──────────────────────────────────────────────────────────────────────
API_HOST = _str("API_HOST", "0.0.0.0")
API_PORT = _int("API_PORT", 8000)

# ─── WebSocket Client (RPi → Nuvem) ───────────────────────────────────────────
WS_SERVER_URL   = _str ("WS_SERVER_URL",   "ws://ws_server:8765/ws/device")
WS_SECRET_TOKEN = _str ("WS_SECRET_TOKEN", "meu-token-secreto")
WS_ENABLED      = _bool("WS_ENABLED",      True)

# ─── Sistema ──────────────────────────────────────────────────────────────────
SYSTEM_START_DATE = _str("SYSTEM_START_DATE", "2025-07-17")

# ─── Projeto da usina ─────────────────────────────────────────────────────────
USINA_PLACAS       = _int  ("USINA_PLACAS",       17)
USINA_PLACA_WP     = _int  ("USINA_PLACA_WP",     605)
USINA_KWH_DIA      = _float("USINA_KWH_DIA",      44.57)   # geração prevista
USINA_INVERSOR_W   = _int  ("USINA_INVERSOR_W",   10000)
USINA_I_MAX_MPPT_A = _float("USINA_I_MAX_MPPT_A", 26.0)    # por entrada

# ─── Telegram Notificações ────────────────────────────────────────────────────
TELEGRAM_ENABLED    = _bool("TELEGRAM_ENABLED",    True)
TELEGRAM_BOT_TOKEN  = _str ("TELEGRAM_BOT_TOKEN",  "")
TELEGRAM_CHAT_ID    = _str ("TELEGRAM_CHAT_ID",     "")
TELEGRAM_COOLDOWN_S = _int ("TELEGRAM_COOLDOWN_S",  1800)

# ─── Localização ─────────────────────────────────────────────────────────────
LATITUDE  = _float("LATITUDE",  -7.1932314)
LONGITUDE = _float("LONGITUDE", -35.8829929)

# ─── Segurança ────────────────────────────────────────────────────────────────
ADMIN_USER      = _str("ADMIN_USER",     "admin")
ADMIN_PASSWORD  = _str("ADMIN_PASSWORD", "admin123")
JWT_SECRET_KEY  = _str("JWT_SECRET_KEY", "sua-chave-secreta-super-protegida-123")
JWT_ALGORITHM   = _str("JWT_ALGORITHM",  "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = _int("ACCESS_TOKEN_EXPIRE_MINUTES", 43200)
