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
  7. Gestão de estado noturno: ao receber TimeoutError / ConnectionRefused /
     NoSocketAvailableError (inversor desligado sem sol), entra em modo de
     espera longa e registra: "Inversor Offline - Aguardando luz solar".
"""

import logging
import time
import threading
from datetime import datetime, date, timezone, timedelta

import requests as _requests
from pysolarmanv5 import PySolarmanV5, V5FrameError  # type: ignore
from pysolarmanv5.pysolarmanv5 import NoSocketAvailableError  # type: ignore

import db
import ws_client
import config
import log_manager
import telegram_notifier as tg

# ─── Logging ──────────────────────────────────────────────────────────────────
log_manager.init_logging()
logger = logging.getLogger("collector")

# ─── Janela Solar Dinâmica (sunrise-sunset.org) ────────────────────────────────

_janela_cache: dict = {}  # {"date": date, "inicio": datetime, "fim": datetime}


def _janela_solar() -> tuple[datetime, datetime]:
    """
    Retorna (inicio, fim) do período solar de hoje, com margem configurada.
    Usa a API sunrise-sunset.org com as coordenadas do config.py.
    Resultado é cacheado por dia — só faz uma requisição HTTP por dia.
    Em caso de falha na API, usa os horários fixos de fallback do config.py.
    """
    hoje = date.today()
    if _janela_cache.get("date") == hoje:
        return _janela_cache["inicio"], _janela_cache["fim"]

    try:
        resp = _requests.get(
            "https://api.sunrise-sunset.org/json",
            params={
                "lat": config.LATITUDE,
                "lng": config.LONGITUDE,
                "date": hoje.isoformat(),
                "formatted": 0,
            },
            timeout=10,
        )
        resp.raise_for_status()
        data = resp.json()["results"]

        # A API retorna UTC — converte para horário local
        sunrise_utc = datetime.fromisoformat(data["sunrise"])
        sunset_utc  = datetime.fromisoformat(data["sunset"])
        sunrise_local = sunrise_utc.astimezone().replace(tzinfo=None)
        sunset_local  = sunset_utc.astimezone().replace(tzinfo=None)

        margem = timedelta(minutes=config.MARGEM_SOLAR_MIN)
        inicio = sunrise_local - margem
        fim    = sunset_local  + margem

        _janela_cache["date"]   = hoje
        _janela_cache["inicio"] = inicio
        _janela_cache["fim"]    = fim
        logger.info(
            "Janela solar atualizada: %s – %s (margem ±%dmin)",
            inicio.strftime("%H:%M"), fim.strftime("%H:%M"), config.MARGEM_SOLAR_MIN,
        )
        return inicio, fim

    except Exception as exc:
        logger.warning(
            "Falha ao buscar sunrise-sunset.org: %s. Usando horários fixos (%02dh–%02dh).",
            exc, config.HORA_INICIO_SOLAR_FALLBACK, config.HORA_FIM_SOLAR_FALLBACK,
        )
        now = datetime.now()
        inicio = now.replace(hour=config.HORA_INICIO_SOLAR_FALLBACK, minute=0, second=0, microsecond=0)
        fim    = now.replace(hour=config.HORA_FIM_SOLAR_FALLBACK,    minute=0, second=0, microsecond=0)
        return inicio, fim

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
    try:
        # Bloco A (reg 58–90) — Status, Energia, Temperatura
        bloco_a = modbus.read_holding_registers(register_addr=config.BLOCO_A_START, quantity=config.BLOCO_A_COUNT)
        # Bloco B (reg 109–112) — Strings DC
        bloco_b = modbus.read_holding_registers(register_addr=config.BLOCO_B_START, quantity=config.BLOCO_B_COUNT)
        # Bloco C (reg 596–615) — Saída AC (alguns modelos); só é lido se algum registrador estiver nele
        bloco_c = []
        if _usa_bloco_c():
            bloco_c = modbus.read_holding_registers(register_addr=config.BLOCO_C_START, quantity=config.BLOCO_C_COUNT)
    except Exception as e:
        logger.error(f"Erro na leitura Modbus: {e}")
        raise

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
            logger.warning("Conexão com o inversor caiu (%s). Reconectando.", e)
            _fechar(modbus)
    modbus = _criar_cliente()
    try:
        return modbus, _ler_telemetria(modbus)
    except Exception:
        _fechar(modbus)
        raise


# ─── Avaliação de Alertas Telegram ────────────────────────────────────────────────

def _avaliar_alertas_telegram(dados: dict) -> None:
    """
    Avalia os dados de telemetria e envia/resolve alertas via Telegram.
    Espelha a lógica do useAlerts.ts do frontend.
    """
    temp    = dados.get("temp_inversor", 0)
    i_pv1   = dados.get("i_pv1", 0)
    i_pv2   = dados.get("i_pv2", 0)
    p_pv1   = dados.get("p_pv1", 0)
    p_pv2   = dados.get("p_pv2", 0)
    v_l1    = dados.get("v_l1", 0)
    f_grid  = dados.get("f_grid", 0)
    status  = dados.get("status_code", -1)
    is_gen  = (p_pv1 + p_pv2) > 50 or status == 2

    # ─ Fault ────────────────────────────────────────────────────────
    if status == 3:
        tg.send_if_needed(
            "fault", "critical",
            "Falha no Inversor",
            f"O inversor entrou em modo FAULT (código 3).\n"
            f"▸ Verifique o display do equipamento\n"
            f"▸ Confira se há sobrecarga ou curto nos painéis\n"
            f"▸ Reinicie o inversor se necessário",
        )
    else:
        tg.resolve_if_active("fault", "Inversor — Falha resolvida")

    # ─ Temperatura ────────────────────────────────────────────
    if temp >= 75:
        tg.send_if_needed(
            "temp_crit", "critical",
            "Temperatura Crítica — Inversor",
            f"Temp atual: {temp:.1f} °C  |  Limite: 75 °C\n"
            f"▸ Risco iminente de desligamento térmico\n"
            f"▸ Verifique ventilação e obstrução do dissipador",
        )
    elif temp >= 65:
        tg.send_if_needed(
            "temp_warn", "warning",
            "Temperatura Elevada — Inversor",
            f"Temp atual: {temp:.1f} °C  |  Aviso: ≥ 65 °C\n"
            f"▸ Confira a ventilação do ambiente de instalação",
        )
    else:
        tg.resolve_if_active("temp_crit", "Temperatura crítica resolvida")
        tg.resolve_if_active("temp_warn", "Temperatura normalizada")

    # ─ Sobrecorrente MPPT ──────────────────────────────────────────
    for idx, i_pv in [(1, i_pv1), (2, i_pv2)]:
        if i_pv >= 26:
            tg.send_if_needed(
                f"i_pv{idx}_crit", "critical",
                f"Sobrecorrente — String PV{idx}",
                f"Corrente medida: {i_pv:.1f} A  |  Limite: 26 A\n"
                f"▸ Verifique o string box e os fusíveis do PV{idx}\n"
                f"▸ Possível curto ou módulo defeituoso",
            )
        else:
            tg.resolve_if_active(f"i_pv{idx}_crit", f"Corrente PV{idx} normalizada")

    # ─ Tensão AC ─────────────────────────────────────────────────
    if is_gen and v_l1 > 0:
        if v_l1 < 200:
            tg.send_if_needed(
                "v_grid_low", "warning",
                "Sub-tensão na Rede Elétrica",
                f"Tensão L1: {v_l1:.1f} V  |  Mínimo: 200 V\n"
                f"▸ Contate a concessionária se persistir",
            )
        elif v_l1 > 253:
            tg.send_if_needed(
                "v_grid_high", "warning",
                "Sobre-tensão na Rede Elétrica",
                f"Tensão L1: {v_l1:.1f} V  |  Máximo: 253 V\n"
                f"▸ O inversor pode desligar por proteção\n"
                f"▸ Contate a concessionária se persistir",
            )
        else:
            tg.resolve_if_active("v_grid_low", "Tensão AC normalizada")
            tg.resolve_if_active("v_grid_high", "Tensão AC normalizada")

    # ─ Frequência AC ─────────────────────────────────────────────
    if is_gen and f_grid > 0 and (f_grid < 59.5 or f_grid > 60.5):
        tg.send_if_needed(
            "freq", "warning",
            "Frequência da Rede Anormal",
            f"Frequência: {f_grid:.2f} Hz  |  Normal: 59.5–60.5 Hz\n"
            f"▸ Instabilidade na rede da concessionária",
        )
    else:
        tg.resolve_if_active("freq", "Frequência normalizada")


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

    _estava_offline = False
    _resumo_enviado_hoje = False

    modbus = None
    alvo = None
    ultima_gravacao = ultimo_log = float("-inf")

    while True:
        inicio = time.monotonic()
        gravar = inicio - ultima_gravacao >= config.INTERVALO_BANCO_S - 0.5
        if gravar:
            # Pega mudanças feitas via API; se o endereço mudou, reconecta
            carregar_config_banco()
            novo_alvo = (config.INVERTER_IP, config.INVERTER_PORT, config.LOGGER_SN, config.MB_SLAVE_ID)
            if modbus is not None and novo_alvo != alvo:
                _fechar(modbus)
                modbus = None
            alvo = novo_alvo

        manter_conexao = False
        try:
            modbus, dados = _ler_com_conexao(modbus)

            # ── Inserção no banco ────────────────────────────────────────────
            if gravar:
                db.inserir_telemetria(dados)
                ultima_gravacao = inicio

            # ── Push para a nuvem via WebSocket ───────────────────────────────
            if config.WS_ENABLED:
                ws_client.enqueue(dados)

            if _estava_offline:
                logger.info(
                    "Inversor Online — retomando coleta normal (%.1f°C | status=%d).",
                    dados["temp_inversor"], dados["status_code"],
                )
                _estava_offline = False
                # Notifica recuperação de comunicação
                tg.resolve_if_active("offline", "Inversor voltou a comunicar")

            if gravar:
                # ── Avaliação de alertas para Telegram ───────────────────────────
                _avaliar_alertas_telegram(dados)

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
            manter_conexao = True
            gasto = time.monotonic() - inicio
            time.sleep(max(config.INTERVALO_NORMAL_S - gasto, 0.5))

        except (ConnectionRefusedError, TimeoutError, OSError) as e:
            # Erro de conexão genérico (ex: inversor dormindo à noite)
            if not _estava_offline:
                logger.warning(
                    "Inversor Offline (ou rede indisponível). Mudando para modo noturno (espera de %ds). Erro: %s",
                    config.INTERVALO_NOTURNO_S, str(e),
                )
                _estava_offline = True
                tg.send_if_needed(
                    alert_id="offline",
                    severity="warning",
                    title="Inversor Sem Comunicação",
                    message=(
                        f"Datalogger: {config.INVERTER_IP}:{config.INVERTER_PORT}\n"
                        f"▸ Verificar rede local e cabo do datalogger\n"
                        f"▸ Pode ser desligamento noturno normal"
                    ),
                    cooldown_s=3600,  # 1h — evita spam durante a noite
                )

            # Registra no banco mesmo offline (opcional, para gráfico de status 0)
            # db.inserir_telemetria({"status_code": 0})

            time.sleep(config.INTERVALO_NOTURNO_S)

        except NoSocketAvailableError as e:
            agora = datetime.now()
            sol_inicio, sol_fim = _janela_solar()
            periodo_solar = sol_inicio <= agora < sol_fim

            if not periodo_solar:
                # À noite: comportamento silencioso esperado
                if not _estava_offline:
                    logger.warning(
                        "Inversor desligado (modo noturno). Aguardando %ds. [%s fora de %s–%s]",
                        config.INTERVALO_NOTURNO_S,
                        agora.strftime("%H:%M"),
                        sol_inicio.strftime("%H:%M"),
                        sol_fim.strftime("%H:%M"),
                    )
                    _estava_offline = True
                time.sleep(config.INTERVALO_NOTURNO_S)

            else:
                # Durante o dia: pode ser falha real — tenta novamente antes de alertar
                logger.warning(
                    "NoSocketAvailable durante período solar (%s, janela %s–%s). Iniciando retentativas (max=%d)...",
                    agora.strftime("%H:%M"),
                    sol_inicio.strftime("%H:%M"),
                    sol_fim.strftime("%H:%M"),
                    config.MAX_TENTATIVAS_SOCKET,
                )
                recuperado = False
                for tentativa in range(1, config.MAX_TENTATIVAS_SOCKET + 1):
                    time.sleep(30)
                    try:
                        modbus_retry = _criar_cliente()
                        dados = _ler_telemetria(modbus_retry)
                        db.inserir_telemetria(dados)
                        if config.WS_ENABLED:
                            ws_client.enqueue(dados)
                        try:
                            modbus_retry.sock.close()
                        except Exception:
                            pass
                        logger.info(
                            "Reconectado após %d tentativa(s). Retomando coleta normal.",
                            tentativa,
                        )
                        recuperado = True
                        break
                    except Exception as retry_err:
                        logger.warning(
                            "Tentativa %d/%d falhou: %s",
                            tentativa, config.MAX_TENTATIVAS_SOCKET, str(retry_err),
                        )

                if not recuperado:
                    if not _estava_offline:
                        logger.error(
                            "Falha de socket após %d tentativas durante período solar. Declarando offline.",
                            config.MAX_TENTATIVAS_SOCKET,
                        )
                        _estava_offline = True
                        tg.send_if_needed(
                            alert_id="offline",
                            severity="critical",
                            title="⚠️ Falha de Comunicação Durante Geração Solar",
                            message=(
                                f"Datalogger: {config.INVERTER_IP}:{config.INVERTER_PORT}\n"
                                f"Hora: {agora.strftime('%H:%M')} — dentro da janela solar ({sol_inicio.strftime('%H:%M')}–{sol_fim.strftime('%H:%M')})\n"
                                f"▸ {config.MAX_TENTATIVAS_SOCKET} tentativas falharam\n"
                                f"▸ Verifique a rede e o cabo do datalogger\n"
                                f"▸ Possível travamento do LSW-3"
                            ),
                            cooldown_s=1800,
                        )
                    time.sleep(config.INTERVALO_NOTURNO_S)

        except V5FrameError as e:
            logger.error("Erro de frame SolarmanV5: %s. Tentando novamente...", str(e))
            time.sleep(5)

        except Exception as e:
            logger.exception("Erro crítico no loop do collector: %s", str(e))
            time.sleep(10)

        finally:
            if modbus is not None and not manter_conexao:
                _fechar(modbus)
                modbus = None


if __name__ == "__main__":
    run()
