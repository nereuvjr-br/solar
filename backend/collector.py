"""
collector.py — Worker de coleta de telemetria do inversor Deye.

Fluxo principal:
  1. Conecta ao datalogger via SolarmanV5 (Modbus TCP encapsulado).
  2. Lê 3 blocos contíguos de registradores (Bloco A, B e C) para
     minimizar o número de transações TCP com o hardware.
  3. Converte os valores brutos (÷10 ou ÷100 conforme o manual).
  4. Calcula as potências DC (P = V × I) para cada string.
  5. Persiste o registro completo no banco SQLite via db.py.
  6. Aguarda INTERVALO_NORMAL_S e repete. Toda leitura vai para a tela;
     o banco e os alertas ficam no ritmo de INTERVALO_BANCO_S.
  7. Leitura que falha, por qualquer motivo, segue um caminho só (_leitura_falhou):
     de dia tenta de novo a cada 30 s e avisa depois de 5 min sem leitura com sol
     firme; de noite o inversor dorme, então espera mais e fica em silêncio.
"""

import logging
import time
import threading
from datetime import datetime, timedelta
from typing import Any, Callable, Dict, Optional

from pysolarmanv5 import PySolarmanV5  # type: ignore

import db
import sol
import ws_client
import config
import log_manager
import telegram_notifier as tg

# ─── Logging ──────────────────────────────────────────────────────────────────
log_manager.init_logging()
logger = logging.getLogger("collector")

# ─── Inicialização de Configuração do Banco ───────────────────────────────────

def carregar_config_banco() -> None:
    """Tenta ler as configurações salvas no banco de dados para o módulo config."""
    # Mapa: chave JSON (frontend) -> atributo em config.py (Python)
    json_to_conf = {
        "inverter_ip":         "INVERTER_IP",
        "inverter_port":       "INVERTER_PORT",
        "logger_sn":           "LOGGER_SN",
        "mb_slave_id":         "MB_SLAVE_ID",
        "intervalo_normal":    "INTERVALO_NORMAL_S",
        "intervalo_noturno":   "INTERVALO_NOTURNO_S",
        "ws_enabled":          "WS_ENABLED",
        "ws_server_url":       "WS_SERVER_URL",
        "ws_secret_token":     "WS_SECRET_TOKEN",
        # Telegram
        "telegram_enabled":    "TELEGRAM_ENABLED",
        "telegram_bot_token":  "TELEGRAM_BOT_TOKEN",
        "telegram_chat_id":    "TELEGRAM_CHAT_ID",
        "telegram_cooldown_s": "TELEGRAM_COOLDOWN_S",
        # Localização (janela solar dinâmica)
        "latitude":            "LATITUDE",
        "longitude":           "LONGITUDE",
        # Sistema
        "system_start_date":   "SYSTEM_START_DATE",
        # Blocos Modbus
        "bloco_a_start":       "BLOCO_A_START",
        "bloco_a_count":       "BLOCO_A_COUNT",
        "bloco_b_start":       "BLOCO_B_START",
        "bloco_b_count":       "BLOCO_B_COUNT",
        "bloco_c_start":       "BLOCO_C_START",
        "bloco_c_count":       "BLOCO_C_COUNT",
        # Registradores
        "reg_status":          "REG_STATUS",
        "reg_temp":            "REG_TEMP",
        "reg_e_dia":           "REG_E_DIA",
        "reg_e_total":         "REG_E_TOTAL",
        "reg_v_pv1":           "REG_V_PV1",
        "reg_i_pv1":           "REG_I_PV1",
        "reg_v_pv2":           "REG_V_PV2",
        "reg_i_pv2":           "REG_I_PV2",
        "reg_v_l1":            "REG_V_L1",
        "reg_v_l2":            "REG_V_L2",
        "reg_v_l3":            "REG_V_L3",
        "reg_i_l1":            "REG_I_L1",
        "reg_i_l2":            "REG_I_L2",
        "reg_i_l3":            "REG_I_L3",
        "reg_f_grid":          "REG_F_GRID",
        "reg_p_total":         "REG_P_TOTAL",
        "reg_pf":              "REG_PF",
    }

    try:
        saved_configs = db.obter_configs()
        if not saved_configs:
            return

        for json_key, valor_str in saved_configs.items():
            conf_key = json_to_conf.get(json_key)
            if conf_key and hasattr(config, conf_key):
                orig_val = getattr(config, conf_key)
                if isinstance(orig_val, bool):
                    val = valor_str.lower() == 'true'
                elif isinstance(orig_val, int):
                    val = int(valor_str)
                elif isinstance(orig_val, float):
                    val = float(valor_str)
                else:
                    val = valor_str
                
                setattr(config, conf_key, val)
                logger.debug("Collector: Config atualizado: %s = %r", conf_key, val)
    except Exception as e:
        logger.error("Falha ao restaurar configurações do banco: %s", str(e))


# ─── Helpers de conversão ─────────────────────────────────────────────────────

def _f(raw: int, divisor: float = 10.0) -> float:
    """Converte valor Modbus bruto para a unidade real (÷10 por padrão)."""
    return round(raw / divisor, 2)


def _offset(reg_abs: int, bloco_start: int) -> int:
    """Calcula o índice (offset) de um registrador dentro de um bloco lido."""
    return reg_abs - bloco_start


# ─── Leitura dos registradores ────────────────────────────────────────────────

def _usa_bloco_c() -> bool:
    inicio, fim = config.BLOCO_C_START, config.BLOCO_C_START + config.BLOCO_C_COUNT
    return any(inicio <= v < fim for k, v in vars(config).items()
               if k.startswith("REG_") and isinstance(v, int))


def _ler_telemetria(modbus: PySolarmanV5) -> dict:
    """
    Realiza a leitura dos registradores em blocos e retorna um dict formatado.
    Lida com a diferença entre as tabelas de Deye Trifásico e Monofásico.
    """
    # Bloco A (reg 58–90) — Status, Energia, Temperatura
    bloco_a = modbus.read_holding_registers(register_addr=config.BLOCO_A_START, quantity=config.BLOCO_A_COUNT)
    # Bloco B (reg 109–112) — Strings DC
    bloco_b = modbus.read_holding_registers(register_addr=config.BLOCO_B_START, quantity=config.BLOCO_B_COUNT)
    # Bloco C (reg 596–615) — Saída AC (alguns modelos); só é lido se algum registrador estiver nele
    bloco_c = []
    if _usa_bloco_c():
        bloco_c = modbus.read_holding_registers(register_addr=config.BLOCO_C_START, quantity=config.BLOCO_C_COUNT)

    # -- Helper para ler de qualquer bloco com base no endereço --
    def get_reg(reg_addr):
        if reg_addr <= 0: return 0
        if config.BLOCO_A_START <= reg_addr < (config.BLOCO_A_START + config.BLOCO_A_COUNT):
            return bloco_a[reg_addr - config.BLOCO_A_START]
        if config.BLOCO_B_START <= reg_addr < (config.BLOCO_B_START + config.BLOCO_B_COUNT):
            return bloco_b[reg_addr - config.BLOCO_B_START]
        if config.BLOCO_C_START <= reg_addr < (config.BLOCO_C_START + config.BLOCO_C_COUNT):
            return bloco_c[reg_addr - config.BLOCO_C_START]
        return 0

    # -- Extração formatada --
    # Status e Saúde
    status_code = get_reg(config.REG_STATUS)
    temp_raw = get_reg(config.REG_TEMP)
    temp_inversor = _f(temp_raw - 1000 if temp_raw > 1000 else temp_raw, 10.0)

    # Energia
    e_dia = _f(get_reg(config.REG_E_DIA), 10.0)
    e_total_raw_low = get_reg(config.REG_E_TOTAL)
    e_total_raw_high = get_reg(config.REG_E_TOTAL + 1)
    e_total = _f((e_total_raw_high << 16) | e_total_raw_low, 10.0)

    # DC Strings (Note: algumas correntes podem ser ÷100 em monofásico)
    v_pv1 = _f(get_reg(config.REG_V_PV1), 10.0)
    i_pv1 = _f(get_reg(config.REG_I_PV1), 10.0 if get_reg(config.REG_I_PV1) < 1000 else 100.0)
    v_pv2 = _f(get_reg(config.REG_V_PV2), 10.0)
    i_pv2 = _f(get_reg(config.REG_I_PV2), 10.0 if get_reg(config.REG_I_PV2) < 1000 else 100.0)
    p_pv1 = int(round(v_pv1 * i_pv1))
    p_pv2 = int(round(v_pv2 * i_pv2))

    # AC Saída
    v_l1 = _f(get_reg(config.REG_V_L1), 10.0)
    v_l2 = _f(get_reg(config.REG_V_L2), 10.0)
    v_l3 = _f(get_reg(config.REG_V_L3), 10.0)
    i_l1_raw = _f(get_reg(config.REG_I_L1), 10.0)
    i_l2 = _f(get_reg(config.REG_I_L2), 10.0)
    i_l3 = _f(get_reg(config.REG_I_L3), 10.0)

    f_grid = _f(get_reg(config.REG_F_GRID), 100.0)
    p_low, p_high = get_reg(config.REG_P_TOTAL), get_reg(config.REG_P_TOTAL + 1)
    p_ativa_total = int(round(((p_high << 16) | p_low) / 10.0))
    i_l1 = i_l1_raw

    # Fator de potência: do registrador, se configurado; senão, P / (V×I).
    pf_raw = get_reg(config.REG_PF)
    s_aparente = v_l1 * i_l1
    if 0 < pf_raw <= 1000:
        fator_potencia = round(pf_raw / 1000.0, 4)
    elif s_aparente > 0:
        fator_potencia = min(round(p_ativa_total / s_aparente, 4), 1.0)
    else:
        fator_potencia = 0.0

    return {
        "v_pv1": v_pv1, "i_pv1": i_pv1, "p_pv1": p_pv1,
        "v_pv2": v_pv2, "i_pv2": i_pv2, "p_pv2": p_pv2,
        "v_l1": v_l1, "v_l2": v_l2, "v_l3": v_l3,
        "i_l1": i_l1, "i_l2": i_l2, "i_l3": i_l3,
        "f_grid": f_grid,
        "p_ativa_total": p_ativa_total,
        "fator_potencia": fator_potencia,
        "e_dia": e_dia,
        "e_total": e_total,
        "temp_inversor": temp_inversor,
        "status_code": status_code,
    }


# ─── Cliente SolarmanV5 ───────────────────────────────────────────────────────

def _criar_cliente() -> PySolarmanV5:
    """Instancia o cliente SolarmanV5 com as configurações atuais do config.py."""
    client = PySolarmanV5(
        address=config.INVERTER_IP,
        serial=config.LOGGER_SN,
        port=config.INVERTER_PORT,
        mb_slave_id=config.MB_SLAVE_ID,
        verbose=False,
        auto_reconnect=False,
        socket_timeout=15,
    )
    # Dá um tempo para o socket firmar no Windows antes de fazer a primeira leitura.
    time.sleep(1)
    return client


def _fechar(modbus) -> None:
    try:
        modbus.disconnect()  # encerra também a thread de leitura da biblioteca
    except Exception:
        try:
            modbus.sock.close()
        except Exception:
            pass


def _ler_com_conexao(modbus):
    """
    Lê usando a conexão já aberta. Se ela caiu, reconecta uma vez antes de
    tratar como falha. Retorna (conexão, dados).
    """
    if modbus is not None:
        try:
            return modbus, _ler_telemetria(modbus)
        except Exception as e:
            logger.warning("Conexão com o inversor caiu (%s: %r). Reconectando.", type(e).__name__, e)
            _fechar(modbus)
    modbus = _criar_cliente()
    try:
        return modbus, _ler_telemetria(modbus)
    except Exception:
        _fechar(modbus)
        raise


# ─── Avisos: tempo mínimo para aparecer e para sumir ──────────────────────────

# Limites das medidas (os mesmos do painel). O de saída é mais folgado, para o aviso não ficar piscando.
# Temperatura de dentro do inversor, que passa de 60 °C em dia normal. Os 60 °C da etiqueta são do ar em volta dele.
TEMP_CRITICA, TEMP_CRITICA_SAI = 75, 70
TEMP_AVISO, TEMP_AVISO_SAI = 65, 60
# Rede de 220 V. O inversor se desliga em 242 V e em 176 V (lido nele): o aviso tem de vir antes.
V_DESLIGA = 242
V_MIN, V_MIN_SAI = 202, 205
V_MAX, V_MAX_SAI = 238, 235
F_MIN, F_MIN_SAI = 59.5, 59.6
F_MAX, F_MAX_SAI = 60.5, 60.4
I_FOLGA_SAI = 1.0            # A abaixo do limite da entrada
DESLIGOU_S = 5 * 60          # parou de gerar até isto depois de uma leitura acima de V_MAX: foi a tensão que o desligou

CONFIRMA_S = 60              # o problema precisa durar isto para virar aviso
NORMAL_S = 180               # e a medida precisa ficar normal por isto para ele ser encerrado
SEM_PRODUCAO_S = 15 * 60
SEM_LEITURA_S = 5 * 60
REPETE_S = 60                # com o aviso aberto, atualiza a linha do banco neste ritmo
UMA_VEZ_S = 12 * 3600        # Telegram: não repete no mesmo dia


class _Cronometro:
    """Há quantos segundos uma condição vale. Perdoa interrupções de até `perdao` segundos."""

    def __init__(self) -> None:
        self.desde: Optional[float] = None
        self.visto = 0.0

    def marcar(self, vale: bool, agora: float, perdao: float) -> Optional[float]:
        # Sem leituras por um tempo (`sem_ver`) não dá para dizer que a condição continuou. Precisa ser mais que o
        # intervalo entre duas leituras e que uma leitura que falhou (a próxima tentativa vem uns 30 s depois)
        sem_ver = max(120, 3 * max(config.INTERVALO_BANCO_S, config.INTERVALO_NORMAL_S))
        if self.desde is not None and agora - self.visto > (sem_ver if vale else perdao):
            self.desde = None
        if not vale:
            return None
        if self.desde is None:
            self.desde = agora
        self.visto = agora
        return agora - self.desde


class _Aviso:
    def __init__(self, ativo: bool = False) -> None:
        self.ativo = ativo
        self.gravado = float("-inf")
        self.dia = None  # último dia em que foi criado, para os que só saem uma vez por dia
        self.ultima = (float("-inf"), 0.0)  # quando e quanto foi a última medida ruim (só a tensão alta usa)
        self.ruim, self.normal = _Cronometro(), _Cronometro()


_avisos: Dict[str, _Aviso] = {}


def _aviso(alert_id: str) -> _Aviso:
    return _avisos.setdefault(alert_id, _Aviso())


def _levantar(alert_id: str, severity: str, title: str, message: str, cooldown_s: Optional[int] = None) -> None:
    """Cria o aviso ou, se ele já está aberto, confirma de tempos em tempos que o problema continua."""
    a, agora = _aviso(alert_id), time.monotonic()
    if a.ativo and agora - a.gravado < REPETE_S:
        return
    if not a.ativo:
        logger.warning("Aviso: %s", title)
    tg.send_if_needed(alert_id, severity, title, message, cooldown_s=cooldown_s, continua=a.ativo)
    a.ativo, a.gravado = True, agora


def _encerrar(alert_id: str, title: Optional[str]) -> None:
    """
    Encerra o aviso, se estiver aberto. Se o banco não respondeu, continua aberto e a próxima leitura tenta de novo.
    Sem `title`, encerra calado: o problema não acabou, outro aviso é que conta melhor o que está havendo.
    """
    a = _aviso(alert_id)
    if a.ativo:
        a.ativo = not tg.resolve_if_active(alert_id, title or "", avisar=title is not None)


def _ja_saiu_hoje(alert_id: str) -> bool:
    a, hoje = _aviso(alert_id), datetime.now().date()
    if a.dia != hoje and db.alerta_no_dia(alert_id, hoje):
        a.dia = hoje
    return a.dia == hoje


def _regra(
    alert_id: str, ruim: bool, normal: bool,
    severity: str, title: str, message: str, volta: Optional[str],
    confirma_s: float = CONFIRMA_S, pode: bool = True, uma_vez_por_dia: bool = False,
) -> None:
    """
    Avalia uma medida. `ruim` abre o aviso depois de `confirma_s`; `normal` encerra depois de NORMAL_S.
    Entre os dois limites, nada muda. `pode=False` impede de abrir, mas não encerra.
    """
    a, agora = _aviso(alert_id), time.monotonic()
    ha_ruim = a.ruim.marcar(ruim, agora, perdao=30)
    ha_normal = a.normal.marcar(normal, agora, perdao=0)
    if a.ativo:
        if ha_normal is not None and ha_normal >= NORMAL_S:
            _encerrar(alert_id, volta)
            return
    elif ha_ruim is None or ha_ruim < confirma_s or not pode or (uma_vez_por_dia and _ja_saiu_hoje(alert_id)):
        return
    if ruim:
        _levantar(alert_id, severity, title, message, UMA_VEZ_S if uma_vez_por_dia else None)
        a.dia = datetime.now().date()


def _n(valor: float, casas: int = 1) -> str:
    return f"{valor:.{casas}f}".replace(".", ",")


# ─── Avaliação de Alertas ─────────────────────────────────────────────────────

def _avaliar_alertas_telegram(dados: dict) -> None:
    """
    Avalia os dados de telemetria e abre/encerra os avisos (banco, celular e Telegram).
    Espelha a lógica do useAlerts.ts do frontend.
    """
    temp    = dados.get("temp_inversor", 0)
    p_pv    = dados.get("p_pv1", 0) + dados.get("p_pv2", 0)
    v_pv    = max(dados.get("v_pv1", 0), dados.get("v_pv2", 0))
    p_saida = dados.get("p_ativa_total", 0)
    v_l1    = dados.get("v_l1", 0)
    f_grid  = dados.get("f_grid", 0)
    status  = dados.get("status_code", 0)
    is_gen  = p_pv > 50 or status == 2

    # ─ Falha declarada pelo inversor: avisa na primeira leitura ──────────────
    falha = status in (3, 5)
    _regra(
        "fault", falha, not falha, "critical",
        "O inversor está com defeito",
        "Ele avisou que encontrou uma falha. Anote o que aparece no visor e chame o instalador.\n"
        f"Código {status}",
        "O inversor saiu da falha", confirma_s=0,
    )
    estranho = not falha and status not in (0, 1, 2)
    _regra(
        "fault_unknown", estranho, not estranho, "warning",
        "O inversor enviou um aviso que não reconhecemos",
        f"Se continuar por mais de um dia, mostre ao instalador.\nCódigo {status}",
        "O inversor voltou a um estado conhecido",
    )

    # ─ Sol nas placas e nada saindo, seja qual for o código do inversor ──────
    sem_rede = v_l1 < 50
    parado = p_saida < 50 and sol.esta_firme(datetime.now())
    _regra(
        "sem_producao", parado and v_pv > 150, p_saida >= 50, "critical",
        "A usina não está gerando",
        ("Há sol nas placas, mas o inversor está sem a energia da rua. Veja se faltou luz na casa ou se o "
         "disjuntor do solar está desligado. Se ele cair de novo, chame o instalador.\n" if sem_rede else
         "Há sol nas placas, mas a tensão da rede está fora do normal, e o inversor deve ter parado para se proteger. "
         "Ele volta sozinho quando ela normalizar. Se demorar, avise a Energisa.\n" if not V_MIN <= v_l1 <= V_MAX else
         "Há sol nas placas e a rede está ligada, mas o inversor não está produzindo. Veja se há algum aviso "
         "no visor dele e chame o instalador se não voltar.\n")
        + f"Saída: {p_saida} W e {_n(v_l1, 0)} V; placas: {_n(v_pv, 0)} V",
        "A usina voltou a gerar", confirma_s=SEM_PRODUCAO_S,
    )

    # ─ Temperatura ───────────────────────────────────────────────────────────
    _regra(
        "temp_crit", temp >= TEMP_CRITICA, temp < TEMP_CRITICA_SAI, "critical",
        "O inversor está quente demais",
        "Ele pode se desligar para se proteger. Veja se há algo tampando a ventilação e chame o instalador "
        f"se não esfriar.\n{_n(temp)} °C, limite de {TEMP_CRITICA} °C",
        "A temperatura do inversor baixou",
    )
    _regra(
        "temp_warn", temp >= TEMP_AVISO, temp < TEMP_AVISO_SAI, "warning",
        "O inversor está mais quente que o normal",
        f"Deixe o espaço em volta dele livre para o ar circular.\n{_n(temp)} °C, aviso a partir de {TEMP_AVISO} °C",
        "A temperatura do inversor voltou ao normal",
        pode=temp < TEMP_CRITICA and not _aviso("temp_crit").ativo,  # o grave já diz tudo
    )

    # ─ Corrente no limite da entrada: não é perigo, é sol desperdiçado ───────
    limite = config.USINA_I_MAX_MPPT_A
    for idx in (1, 2):
        i_pv = dados.get(f"i_pv{idx}", 0)
        _regra(
            f"i_pv{idx}_limite", i_pv >= limite, i_pv < limite - I_FOLGA_SAI, "warning",
            "Parte do sol está sendo desperdiçada",
            "As placas estão mandando mais energia do que a entrada do inversor aceita, e o excesso se perde. "
            "Não é perigoso. Mostre este aviso ao instalador.\n"
            f"Entrada PV{idx}: {_n(i_pv)} A de {_n(limite, 0)} A",
            f"A entrada PV{idx} saiu do limite", uma_vez_por_dia=True,
        )

    # ─ Tensão: vale também com o inversor parado ─
    na_rede = not sem_rede
    volta = "A tensão da rede voltou ao normal" if na_rede else None  # sem rede não há tensão para ter voltado
    _regra(
        "v_grid_low", na_rede and v_l1 < V_MIN, not na_rede or v_l1 >= V_MIN_SAI, "warning",
        "A energia da rua está fraca",
        "O problema vem da rede, não das placas. Se acontecer com frequência, avise a Energisa.\n"
        f"{_n(v_l1)} V, aviso abaixo de {V_MIN} V",
        volta,
    )
    # Quando ele se desliga por tensão alta, a usina para de empurrar a tensão e ela cai; minutos depois ele religa e tudo se
    # repete. Por isso, parado com sol firme não é "voltou ao normal", e parar logo depois de uma tensão alta também é problema.
    alta, agora = _aviso("v_grid_high"), time.monotonic()
    if v_l1 > V_MAX:
        alta.ultima = (agora, v_l1)
    desligou = na_rede and parado and v_l1 <= V_MAX and agora - alta.ultima[0] <= DESLIGOU_S
    _regra(
        "v_grid_high", v_l1 > V_MAX or desligou, not na_rede or (v_l1 <= V_MAX_SAI and not parado), "warning",
        "A tensão no inversor está alta demais",
        f"O inversor se desliga sozinho se ela passar de {V_DESLIGA} V, e volta depois. Parte vem da rua e parte da própria "
        "usina, quando ela manda muita energia. Se repetir, peça ao instalador para medir no inversor e no relógio e conferir "
        "os cabos.\n" + (f"Chegou a {_n(alta.ultima[1])} V e ele parou de gerar" if desligou else
                         f"{_n(v_l1)} V, aviso acima de {V_MAX} V"),
        volta,
    )
    if _aviso("v_grid_low").ativo and alta.ativo:  # uma tomou o lugar da outra
        _encerrar("v_grid_high" if v_l1 < V_MIN else "v_grid_low", None)

    mede_f = is_gen and f_grid > 0
    _regra(
        "freq", mede_f and not F_MIN <= f_grid <= F_MAX, not mede_f or F_MIN_SAI <= f_grid <= F_MAX_SAI, "warning",
        "A energia da rua está instável",
        "O inversor pode pausar por segurança e volta sozinho quando a rede normalizar.\n"
        f"{_n(f_grid, 2)} Hz, esperado perto de 60 Hz",
        "A energia da rua voltou ao normal",
    )


# ─── Comunicação com o inversor ───────────────────────────────────────────────

_ultimo_log: Dict[str, float] = {}


def _hora_de_registrar(assunto: str, intervalo_s: float) -> bool:
    """Evita milhares de linhas iguais no log quando um problema dura horas."""
    agora = time.monotonic()
    if agora - _ultimo_log.get(assunto, float("-inf")) < intervalo_s:
        return False
    _ultimo_log[assunto] = agora
    return True


class _Comunicacao:
    """O que se sabe da conversa com o inversor desde que o coletor começou."""

    def __init__(self) -> None:
        self.inicio = datetime.now()
        self.ultima_boa: Optional[datetime] = None  # pode ser de antes de o coletor reiniciar
        self.falhando = False


def _preparar() -> _Comunicacao:
    """Ao começar: retoma os avisos que ficaram abertos e registra se o sistema passou um tempo desligado."""
    com = _Comunicacao()
    abertos = db.alertas_ativos()
    _ultimo_log.clear()
    _avisos.clear()
    _avisos.update({alert_id: _Aviso(ativo=True) for alert_id in abertos})

    ultimo = db.obter_ultimo_registro()
    if ultimo:
        com.ultima_boa = min(datetime.fromisoformat(ultimo["timestamp"]), com.inicio)
        # Com "offline" ou "sem_dados" aberto, a falta de leituras já foi avisada
        if not abertos & {"offline", "sem_dados"} and sol.teve_sol_firme(com.ultima_boa, com.inicio, minutos=15):
            tg.send_if_needed(
                "fora_do_ar", "info", "O painel ficou fora do ar",
                f"Não houve leituras nem avisos de {com.ultima_boa:%d/%m às %H:%M} até {com.inicio:%d/%m às %H:%M}. "
                "Costuma ser falta de luz ou reinício do servidor. A usina pode ter gerado normalmente.",
            )
            tg.resolve_if_active("fora_do_ar", "", avisar=False)
    return com


def _leitura_boa(com: _Comunicacao) -> None:
    com.ultima_boa = datetime.now()
    if com.falhando:
        logger.info("Inversor respondeu. Retomando a coleta normal.")
        com.falhando = False
        _ultimo_log.clear()
    _encerrar("offline", "O inversor voltou a responder")


def _leitura_falhou(com: _Comunicacao, erro: Exception, gasto_s: float) -> float:
    """
    Caminho único para qualquer erro de leitura. Retorna quantos segundos esperar até a próxima tentativa.
    O que decide o aviso é o tempo sem leitura com sol firme, e não o tipo do erro.
    """
    agora = datetime.now()
    acorda, dorme = sol.janela(agora.date())
    de_dia = acorda <= agora < dorme
    com.falhando = True

    if _hora_de_registrar(f"leitura {type(erro).__name__} {de_dia}", 600 if de_dia else 6 * 3600):
        logger.warning(
            "Sem resposta do inversor%s. Erro: %s: %r",
            "" if de_dia else " (de noite ele fica desligado)", type(erro).__name__, erro,
        )

    das, ate = sol.firme(agora.date())
    # A contagem começa com o sol firme: a falta de leitura de madrugada não conta
    desde = max(com.inicio, das, com.ultima_boa or das)
    if das <= agora < ate and agora - desde >= timedelta(seconds=SEM_LEITURA_S):
        ultima = f"\nÚltima leitura: {com.ultima_boa:%d/%m às %H:%M}" if com.ultima_boa else ""
        if not _aviso("offline").ativo:
            tg.resolve_if_active("sem_dados", "", avisar=False)  # é a mesma falta de leitura, vista pela API
        _levantar(
            "offline", "critical", "Sem comunicação com o inversor",
            "O sol já está firme e o inversor não responde há mais de 5 minutos. A usina pode continuar gerando, mas "
            "não conseguimos ver. Confira se ele está ligado e se a internet da casa está funcionando." + ultima,
            cooldown_s=UMA_VEZ_S if _aviso("offline").ativo else None,
        )

    if de_dia:
        return max(30 - gasto_s, 5)
    return max(config.INTERVALO_NOTURNO_S, 30)


def _tentar(o_que: str, funcao: Callable[..., Any], *args: Any) -> None:
    """Um passo que falha (ex.: disco cheio) não pode impedir os seguintes."""
    try:
        funcao(*args)
    except Exception as e:
        if _hora_de_registrar(o_que, 600):
            logger.exception("Não foi possível %s: %s: %r", o_que, type(e).__name__, e)


# ─── Loop principal ──────────────────────────────────────────────────────────────

def run() -> None:
    """
    Loop infinito de coleta de telemetria.
    Deve ser executado como processo independente (systemd / Docker).
    """
    db.init_db()
    carregar_config_banco()

    logger.info(
        "Collector iniciado — alvo: %s:%d  S/N: %d",
        config.INVERTER_IP, config.INVERTER_PORT, config.LOGGER_SN,
    )

    # ── Inicia o thread WebSocket se habilitado ───────────────────────────────
    if config.WS_ENABLED:
        ws_thread = threading.Thread(
            target=ws_client.run,
            name="ws-client",
            daemon=True,
        )
        ws_thread.start()
        logger.info("WS client iniciado em thread daemon.")

    com = _preparar()
    _resumo_enviado_hoje = False

    modbus = None
    alvo = None
    ultima_gravacao = ultimo_log = float("-inf")

    while True:
        inicio = time.monotonic()
        _tentar("enviar as mensagens que faltam no Telegram", tg.mandar_voltas)
        gravar = inicio - ultima_gravacao >= config.INTERVALO_BANCO_S - 0.5
        if gravar:
            # Pega mudanças feitas via API; se o endereço mudou, reconecta
            carregar_config_banco()
            novo_alvo = (config.INVERTER_IP, config.INVERTER_PORT, config.LOGGER_SN, config.MB_SLAVE_ID)
            if modbus is not None and novo_alvo != alvo:
                _fechar(modbus)
                modbus = None
            alvo = novo_alvo

        try:
            modbus, dados = _ler_com_conexao(modbus)
        except Exception as e:
            modbus = None  # _ler_com_conexao já fechou
            time.sleep(_leitura_falhou(com, e, time.monotonic() - inicio))
            continue

        try:
            _leitura_boa(com)

            # ── Push para a nuvem via WebSocket ───────────────────────────────
            if config.WS_ENABLED:
                _tentar("enviar a leitura ao vivo", ws_client.enqueue, dados)

            if gravar:
                ultima_gravacao = inicio
                _tentar("gravar a leitura no banco", db.inserir_telemetria, dados)
                _tentar("avaliar os avisos", _avaliar_alertas_telegram, dados)

                # ── Resumo diário às 20h ─────────────────────────────────────────
                hora_atual = datetime.now().hour
                if hora_atual == 20 and not _resumo_enviado_hoje:
                    tg.send_daily_summary(
                        e_dia=dados["e_dia"],
                        p_pico=dados["p_pv1"] + dados["p_pv2"],
                        temp_max=dados["temp_inversor"],
                        horas_sol=0.0,  # placeholder — pode calcular do histórico
                    )
                    _resumo_enviado_hoje = True
                elif hora_atual != 20:
                    _resumo_enviado_hoje = False

                # -- Formatação do log AC --
                msg_ac = f"AC: L1={dados['v_l1']:.1f}V"
                if config.REG_V_L2 > 0:
                    msg_ac += f" L2={dados['v_l2']:.1f}V L3={dados['v_l3']:.1f}V"

                # Um log por minuto basta: as leituras já estão no banco
                if inicio - ultimo_log >= 59:
                    ultimo_log = inicio
                    logger.info(
                        "[✓] PV1: %.1fV/%.1fA (%dW) | PV2: %.1fV/%.1fA (%dW) | "
                        "%s | P=%dW | E_dia=%.2fkWh | Temp=%.1f°C",
                        dados["v_pv1"], dados["i_pv1"], dados["p_pv1"],
                        dados["v_pv2"], dados["i_pv2"], dados["p_pv2"],
                        msg_ac,
                        dados["p_ativa_total"],
                        dados["e_dia"],
                        dados["temp_inversor"],
                    )

            # ── Intervalo de Coleta ──────────────────────────────────────────
            gasto = time.monotonic() - inicio
            time.sleep(max(config.INTERVALO_NORMAL_S - gasto, 0.5))

        except Exception as e:
            logger.exception("Erro no loop do collector: %s: %r", type(e).__name__, e)
            time.sleep(10)


if __name__ == "__main__":
    run()
