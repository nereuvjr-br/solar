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

# ─── Banco de Dados ───────────────────────────────────────────────────────────
DB_PATH = _str("DB_PATH", "solar.db")
# Pasta das cópias de segurança (ver copia.py). Vazia = não faz cópias; o docker-compose.yml define.
COPIAS_DIR = _str("COPIAS_DIR", "")

# ─── API ──────────────────────────────────────────────────────────────────────
API_HOST = _str("API_HOST", "0.0.0.0")
API_PORT = _int("API_PORT", 8000)
# A API confere as leituras e o espaço em disco e faz a cópia de segurança do dia (desligado nos testes)
VIGIA_ENABLED = _bool("VIGIA_ENABLED", True)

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
# Da etiqueta do inversor. Ela também diz: 70 a 500 V por entrada (550 V no máximo), curto de 39 A por entrada, saída de até 50 A
USINA_INVERSOR_W     = _int  ("USINA_INVERSOR_W",     10000)  # nominal
USINA_INVERSOR_MAX_W = _int  ("USINA_INVERSOR_MAX_W", 11000)
USINA_ENTRADA_MAX_W  = _int  ("USINA_ENTRADA_MAX_W",  13000)  # potência de placas que ele aceita
USINA_I_MAX_MPPT_A   = _float("USINA_I_MAX_MPPT_A",   26.0)   # por entrada
# Quanto a mais a usina geraria com uma string em cada entrada. Calculado com as leituras de 19 a 22/12/2026 (8 e 9 placas em
# paralelo): perto de 3%, podendo ir de 0 a 5%. O resto da diferença até o previsto tem outra causa.
USINA_GANHO_LIGACAO_PCT = _float("USINA_GANHO_LIGACAO_PCT", 3.0)

# ─── Telegram Notificações ────────────────────────────────────────────────────
TELEGRAM_ENABLED    = _bool("TELEGRAM_ENABLED",    True)
TELEGRAM_BOT_TOKEN  = _str ("TELEGRAM_BOT_TOKEN",  "")
TELEGRAM_CHAT_ID    = _str ("TELEGRAM_CHAT_ID",     "")
TELEGRAM_COOLDOWN_S = _int ("TELEGRAM_COOLDOWN_S",  1800)

# ─── Localização ─────────────────────────────────────────────────────────────
LATITUDE  = _float("LATITUDE",  -7.1932314)
LONGITUDE = _float("LONGITUDE", -35.8829929)
