"""
api.py — API REST do sistema Deye Bridge.

Framework: FastAPI + Uvicorn
Expõe os dados de telemetria armazenados no SQLite para consumo
por dashboards (ex: Next.js) ou outras aplicações.

Endpoints v1:
  GET /v1/current              → Último registro completo do banco
  GET /v1/history              → Série histórica para construção de gráficos
  GET /v1/summary              → Totais do dia (kWh, pico, temperatura máxima)
"""

import logging
import asyncio
import os
import shutil
import threading
import time
from datetime import datetime, timedelta
from typing import Optional

import websockets
from fastapi import FastAPI, Query, HTTPException, Body, Depends, File, Form, Request, Response, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from pysolarmanv5 import PySolarmanV5

import db
import config
import copia
import faturas
import log_manager
import sol
import telegram_notifier as tg
import usina
import usuarios
from config import API_HOST, API_PORT

# ─── Acesso ───────────────────────────────────────────────────────────────────
# Toda rota exige sessão; só estas ficam abertas
_ROTAS_ABERTAS = {"/v1/acesso", "/v1/primeiro-usuario", "/v1/login", "/v1/logout"}


def exigir_master(request: Request) -> None:
    """Rotas de usuários e de configuração: só o master."""
    if not request.state.usuario["master"]:
        raise HTTPException(status_code=403, detail="Só o administrador pode fazer isso.")


def exigir_sessao(request: Request) -> None:
    if request.scope["route"].path in _ROTAS_ABERTAS:
        return
    usuario = usuarios.da_sessao(request.cookies.get(usuarios.COOKIE))
    if not usuario:
        raise HTTPException(status_code=401, detail="Entre no painel para continuar.")
    request.state.usuario = usuario


# ─── Logging ──────────────────────────────────────────────────────────────────
log_manager.init_logging()
logger = logging.getLogger("api")

# ─── Aplicação FastAPI ────────────────────────────────────────────────────────
app = FastAPI(
    title="Deye Bridge API",
    description=(
        "API de telemetria completa do inversor solar Deye SUN-10K-G02P1-EU-AM2. "
        "Cobre entrada DC (PV1/PV2), saída AC monofásica (L1), "
        "acumuladores de energia e telemetria de saúde."
    ),
    version="2.0.0",
    dependencies=[Depends(exigir_sessao)],
)

# ─── Startup ──────────────────────────────────────────────────────────────────

@app.on_event("startup")
def on_startup() -> None:
    """Garante que o banco e a tabela existam ao iniciar a API."""
    db.init_db()
    faturas.init_schema()
    usuarios.init_schema()
    usuarios.avisar_codigo()

    # Carrega configurações salvas no banco para o módulo config (Persistence)
    try:
        saved_configs = db.obter_configs()
        for json_key, valor_str in saved_configs.items():
            conf_key = _JSON_TO_CONF.get(json_key)
            if conf_key and hasattr(config, conf_key):
                # Tenta converter o valor para o tipo correto (int, bool, float)
                orig_val = getattr(config, conf_key)
                if isinstance(orig_val, bool):
                    val = valor_str.lower() == 'true'
                elif isinstance(orig_val, int):
                    val = int(valor_str)
                elif isinstance(orig_val, float):
                    val = float(valor_str)
                else:
                    val = valor_str
                
                # DB_PATH: nunca sobrescrever com caminho relativo vindo do banco —
                # em Docker o valor correto vem da variável de ambiente DB_PATH.
                if conf_key == "DB_PATH":
                    import os as _os
                    if not _os.path.isabs(str(val)):
                        logger.warning(
                            "DB_PATH no banco (%r) é relativo — mantendo valor do ambiente (%r)",
                            val, config.DB_PATH,
                        )
                        continue
                setattr(config, conf_key, val)
                logger.info("Config restaurado do banco: %s", conf_key)
    except Exception as e:
        logger.error("Falha ao restaurar configurações do banco: %s", str(e))

    _iniciar_vigia()
    logger.info("API v2 iniciada — banco verificado.")


# ─── Vigia ────────────────────────────────────────────────────────────────────
# Quem cria os avisos é o coletor; se ele parar, só a API percebe que as leituras não chegam mais.

SEM_DADOS = timedelta(minutes=15)
_vigia: Optional[threading.Thread] = None


def _conferir_dados(desde: datetime) -> None:
    """Abre o aviso "sem_dados" quando não chega leitura com sol firme e encerra quando ela volta."""
    agora = datetime.now()
    ultimo = db.obter_ultimo_registro()
    lido = datetime.fromisoformat(ultimo["timestamp"]) if ultimo else None
    abertos = db.alertas_ativos()

    if lido and agora - lido < SEM_DADOS:
        if "sem_dados" in abertos:
            tg.resolve_if_active("sem_dados", "O painel voltou a receber dados")
        return
    if "offline" in abertos:  # o coletor está vivo e já avisou
        if "sem_dados" in abertos:
            tg.resolve_if_active("sem_dados", "", avisar=False)
        return

    # A contagem começa com o sol firme (ou quando a API liga): a noite sem leitura é normal,
    # e assim o coletor, que avisa em 5 minutos, sempre fala primeiro
    das, ate = sol.firme(agora.date())
    if das <= agora < ate and agora - max(das, desde, lido or das) >= SEM_DADOS:
        aberto = "sem_dados" in abertos
        tg.send_if_needed(
            "sem_dados", "critical", "O painel parou de receber dados do inversor",
            "Faz mais de 15 minutos que não chega nenhuma leitura. A usina pode continuar gerando, mas não conseguimos "
            "ver. Se não voltar sozinho, reinicie o servidor do painel."
            + (f"\nÚltima leitura: {lido:%d/%m às %H:%M}" if lido else ""),
            cooldown_s=12 * 3600 if aberto else None, continua=aberto,
        )


def _conferir_disco() -> None:
    """Pouco espaço em disco: um aviso por dia, no máximo. Com o disco cheio, leituras e avisos param juntos."""
    agora = datetime.now()
    uso = shutil.disk_usage(os.path.dirname(os.path.abspath(db.DB_PATH)))
    livre_gb, livre_pct = uso.free / 1024**3, uso.free / uso.total * 100
    aberto = "disco_cheio" in db.alertas_ativos()

    if livre_gb >= 5 and livre_pct >= 10:
        if aberto and livre_gb >= 6 and livre_pct >= 12:
            tg.resolve_if_active("disco_cheio", "O servidor voltou a ter espaço em disco")
    elif 8 <= agora.hour < 20 and (aberto or not db.alerta_no_dia("disco_cheio", agora.date())):
        tg.send_if_needed(
            "disco_cheio", "warning", "O servidor está ficando sem espaço",
            "Se o disco encher, o painel para de guardar leituras e de avisar problemas. Apague arquivos que não usa mais "
            "no servidor.\nLivre: " + f"{livre_gb:.1f} GB ({livre_pct:.0f}%)".replace(".", ","),
            cooldown_s=20 * 3600, continua=aberto,
        )


def _conferir_copia() -> None:
    """Faz a cópia de segurança do dia e avisa (uma vez por dia) se faz dois dias que nenhuma dá certo."""
    if not config.COPIAS_DIR:
        return
    agora = datetime.now()
    hoje, erro = agora.date(), ""
    try:
        copia.do_dia(hoje)
    except Exception as e:  # tenta de novo na próxima hora
        erro = str(e)
        logger.error("Cópia de segurança: %s: %s", type(e).__name__, e)

    ultima = copia.ultima(hoje)
    aberto = "copia_atrasada" in db.alertas_ativos()
    if ultima and (hoje - ultima).days < 2:
        if aberto:
            tg.resolve_if_active("copia_atrasada", "A cópia de segurança voltou a funcionar")
    elif 8 <= agora.hour < 20 and (aberto or not db.alerta_no_dia("copia_atrasada", hoje)):
        tg.send_if_needed(
            "copia_atrasada", "warning", "A cópia de segurança não está funcionando",
            "O painel continua normal, mas, se o servidor quebrar, as leituras e as contas mais novas se perdem.\n"
            + (f"Última cópia: {ultima:%d/%m/%Y}" if ultima else "Não encontrei nenhuma cópia na pasta das cópias") + (f"\nMotivo: {erro}" if erro else ""),
            cooldown_s=20 * 3600, continua=aberto,
        )


def _vigiar() -> None:
    desde, voltas = datetime.now(), 0
    while True:
        time.sleep(60)
        tg.mandar_voltas()
        try:
            _conferir_dados(desde)
        except Exception as e:
            logger.error("Vigia (leituras): %s: %r", type(e).__name__, e)
        try:
            if voltas % 60 == 0:  # de hora em hora
                _conferir_disco()
        except Exception as e:
            logger.error("Vigia (disco): %s: %r", type(e).__name__, e)
        try:
            if voltas % 60 == 0:
                _conferir_copia()
        except Exception as e:
            logger.error("Vigia (cópia): %s: %r", type(e).__name__, e)
        voltas += 1


def _iniciar_vigia() -> None:
    global _vigia
    if config.VIGIA_ENABLED and not (_vigia and _vigia.is_alive()):
        _vigia = threading.Thread(target=_vigiar, name="vigia", daemon=True)
        _vigia.start()


# ─── Endpoints v1 ─────────────────────────────────────────────────────────────

@app.exception_handler(usuarios.Erro)
def _erro_usuarios(_: Request, e: usuarios.Erro) -> JSONResponse:
    return JSONResponse({"detail": str(e)}, status_code=429 if isinstance(e, usuarios.MuitasTentativas) else 400)


def _entrar(request: Request, response: Response, usuario_id: int) -> None:
    """Abre a sessão em cookie que o JavaScript da página não consegue ler."""
    https = request.headers.get("x-forwarded-proto", request.url.scheme).split(",")[0].strip() == "https"
    response.set_cookie(
        usuarios.COOKIE, usuarios.abrir_sessao(usuario_id),
        max_age=usuarios.DURACAO_SESSAO_S, httponly=True, samesite="lax", secure=https, path="/",
    )


class Credenciais(BaseModel):
    login: str = Field(max_length=200)
    senha: str = Field(max_length=200)


class PrimeiroUsuario(BaseModel):
    codigo: str = Field(max_length=50)
    senha: str = Field(max_length=200)


class NovaSenha(BaseModel):
    senha: str = Field(max_length=200)


class MinhaSenha(NovaSenha):
    atual: str = Field(max_length=200)


@app.get("/v1/acesso", summary="Diz se falta criar o primeiro usuário", tags=["Acesso"])
def get_acesso() -> dict:
    primeiro = usuarios.nenhum()
    return {"primeiro_acesso": primeiro, "master": usuarios.MASTER if primeiro else None}


@app.post("/v1/primeiro-usuario", summary="Cria o primeiro usuário", tags=["Acesso"])
def primeiro_usuario(dados: PrimeiroUsuario, request: Request, response: Response) -> dict:
    """Exige o código mostrado no terminal do servidor e só funciona enquanto não há usuários."""
    _entrar(request, response, usuarios.criar_primeiro(dados.codigo, dados.senha))
    logger.info("Primeiro usuário (master) criado.")
    return {"ok": True}


@app.post("/v1/login", summary="Entra no painel", tags=["Acesso"])
def login(dados: Credenciais, request: Request, response: Response) -> dict:
    u = usuarios.conferir(dados.login, dados.senha)
    if not u:
        # Sem o nome digitado: às vezes a pessoa escreve a senha no campo errado
        logger.warning("Tentativa de login recusada.")
        raise HTTPException(status_code=401, detail="Usuário ou PIN incorretos.")
    _entrar(request, response, u["id"])
    logger.info("Login: %s", u["login"])
    return {"ok": True}


@app.post("/v1/logout", summary="Sai do painel", tags=["Acesso"])
def logout(request: Request, response: Response) -> dict:
    usuarios.fechar_sessao(request.cookies.get(usuarios.COOKIE))
    response.delete_cookie(usuarios.COOKIE, path="/")
    return {"ok": True}


@app.get("/v1/eu", summary="Usuário da sessão", tags=["Acesso"])
def get_eu(request: Request) -> dict:
    return request.state.usuario


@app.post("/v1/eu/senha", summary="Troca o próprio PIN", tags=["Acesso"])
def trocar_minha_senha(dados: MinhaSenha, request: Request) -> dict:
    eu = request.state.usuario
    if not usuarios.conferir(eu["login"], dados.atual):
        raise HTTPException(status_code=400, detail="O PIN atual está incorreto.")
    usuarios.trocar_senha(eu["id"], dados.senha, manter_sessao=request.cookies.get(usuarios.COOKIE))
    logger.info("%s trocou o próprio PIN.", eu["login"])
    return {"ok": True}


@app.get("/v1/usuarios", summary="Lista os usuários", tags=["Acesso"], dependencies=[Depends(exigir_master)])
def get_usuarios() -> dict:
    return {"usuarios": usuarios.listar()}


@app.post("/v1/usuarios", summary="Cria um usuário", tags=["Acesso"], dependencies=[Depends(exigir_master)])
def post_usuario(dados: Credenciais, request: Request) -> dict:
    novo = usuarios.criar(dados.login, dados.senha)
    logger.info("%s criou um usuário.", request.state.usuario["login"])
    return {"id": novo}


@app.post("/v1/usuarios/{usuario_id}/senha", summary="Define novo PIN para outro usuário", tags=["Acesso"], dependencies=[Depends(exigir_master)])
def post_senha_usuario(usuario_id: int, dados: NovaSenha, request: Request) -> dict:
    if usuario_id == request.state.usuario["id"]:
        raise HTTPException(status_code=400, detail="Para o seu próprio PIN, informe o atual.")
    usuarios.trocar_senha(usuario_id, dados.senha)
    logger.info("%s definiu novo PIN para outro usuário.", request.state.usuario["login"])
    return {"ok": True}


@app.delete("/v1/usuarios/{usuario_id}", summary="Exclui um usuário", tags=["Acesso"], dependencies=[Depends(exigir_master)])
def delete_usuario(usuario_id: int, request: Request) -> dict:
    if usuario_id == request.state.usuario["id"]:
        raise HTTPException(status_code=400, detail="Você não pode excluir o próprio usuário.")
    usuarios.excluir(usuario_id)
    logger.info("%s excluiu um usuário.", request.state.usuario["login"])
    return {"ok": True}


@app.get(
    "/v1/current",
    summary="Leitura atual completa",
    tags=["Telemetria"],
    response_description="Último registro de telemetria com todos os campos."
)
def get_current() -> dict:
    """
    Retorna o registro mais recente do banco de dados, contendo:
    - Tensão, corrente e potência de PV1 e PV2 (entrada DC)
    - Tensão e corrente da saída AC (monofásica: L1; L2 e L3 ficam em 0)
    - Frequência da rede, potência ativa total e fator de potência
    - Energia gerada no dia e energia total acumulada
    - Temperatura interna e código de status do inversor

    Retorna **HTTP 404** se nenhum dado tiver sido coletado ainda.
    """
    registro = db.obter_ultimo_registro()
    if not registro:
        raise HTTPException(
            status_code=404,
            detail="Nenhum dado de telemetria disponível ainda.",
        )

    # Enriquece o retorno com metadados de estado do inversor
    registro["inversor_status"] = db.STATUS_DESCRICAO.get(
        registro.get("status_code", -1), "Desconhecido"
    )

    # Calcula se o dado é recente (≤ 2 min = online)
    try:
        ts = datetime.strptime(registro["timestamp"], "%Y-%m-%d %H:%M:%S")
    except ValueError:
        ts = datetime.fromisoformat(registro["timestamp"])

    delta_s = int((datetime.now() - ts).total_seconds())
    registro["online"]  = delta_s <= 120
    registro["delta_s"] = delta_s

    return registro


@app.get(
    "/v1/history",
    summary="Histórico para gráficos",
    tags=["Telemetria"],
    response_description="Série temporal de registros filtrada por período."
)
def get_history(
    start: Optional[str] = Query(
        default=None,
        description="Início do período (ISO 8601: YYYY-MM-DD ou YYYY-MM-DDTHH:MM:SS)",
        example="2026-02-23",
    ),
    end: Optional[str] = Query(
        default=None,
        description="Fim do período (ISO 8601: YYYY-MM-DD ou YYYY-MM-DDTHH:MM:SS)",
        example="2026-02-23T23:59:59",
    ),
    limit: int = Query(
        default=1440,
        ge=1,
        le=10000,
        description="Máximo de pontos retornados (padrão 1440 = 1 dia a 1 min/ponto).",
    ),
    pontos: Optional[int] = Query(
        default=None,
        ge=50,
        le=5000,
        description="Resume o período inteiro em cerca desta quantidade de leituras (ignora `limit`).",
    ),
) -> dict:
    """
    Retorna a série temporal de leituras para construção de gráficos.

    Os parâmetros `start` e `end` aceitam datas simples (`YYYY-MM-DD`) ou
    data+hora (`YYYY-MM-DDTHH:MM:SS` / `YYYY-MM-DD HH:MM:SS`).

    Exemplos:
    - `/v1/history` → últimas 1440 leituras
    - `/v1/history?start=2026-02-23` → tudo desde 23/02
    - `/v1/history?start=2026-02-23&end=2026-02-23&limit=100`
    """
    # Normaliza separador ISO (T → espaço) para compatibilidade com SQLite
    start_norm = start.replace("T", " ") if start else None
    end_norm   = end.replace("T", " ")   if end   else None

    registros = db.obter_historico(
        data_inicio=start_norm,
        data_fim=end_norm,
        limite=limit,
        pontos=pontos,
    )

    return {
        "count": len(registros),
        "filters": {"start": start, "end": end, "limit": limit},
        "data": registros,
    }


@app.get(
    "/v1/summary",
    summary="Resumo do dia",
    tags=["Telemetria"],
    response_description="Totais e picos do dia consultado.",
)
def get_summary(
    day: Optional[str] = Query(
        default=None,
        description="Dia no formato YYYY-MM-DD (padrão: hoje).",
        example="2026-02-23",
    ),
) -> dict:
    """
    Retorna os totais e máximos do dia especificado:
    - `kwh_dia`: energia gerada no dia (kWh)
    - `pico_potencia_w`: maior potência instantânea registrada (W)
    - `temp_maxima_c`: maior temperatura interna do dia (°C)
    - `total_leituras`: quantas amostras foram armazenadas
    - `primeira_leitura` / `ultima_leitura`: horário do primeiro e último dado

    Útil para widgets de resumo em dashboards.
    """
    resumo = db.obter_resumo_dia(dia=day)
    target_day = day or __import__("datetime").date.today().isoformat()

    if not resumo or resumo.get("total_leituras") == 0:
        return {
            "dia": target_day,
            "total_leituras": 0,
            "kwh_dia": None,
            "pico_potencia_w": None,
            "temp_maxima_c": None,
            "primeira_leitura": None,
            "ultima_leitura": None,
        }

    resumo["dia"] = target_day
    return resumo


@app.get("/v1/ping", summary="Ping da API", tags=["Sistema"])
def ping():
    """Retorna o estado básico da API para teste de conectividade."""
    return {"status": "online", "server_time": datetime.now().isoformat()}


@app.get("/v1/sol", summary="Nascer, pôr do sol e horário de sol firme", tags=["Sistema"])
def get_sol() -> dict:
    """Calculado no servidor, sem internet. Com sol firme a usina tem de estar gerando; fora dele o silêncio é normal."""
    hoje = datetime.now().date()
    (nascer, por), (das, ate) = sol.horarios(hoje), sol.firme(hoje)
    return {
        "dia": hoje.isoformat(),
        "nascer": f"{nascer:%H:%M}", "por": f"{por:%H:%M}",
        "firme_das": f"{das:%H:%M}", "firme_ate": f"{ate:%H:%M}",
        "latitude": round(config.LATITUDE, 1), "longitude": round(config.LONGITUDE, 1),
    }


# ─── Usina e faturas ──────────────────────────────────────────────────────────

@app.get("/v1/diario", summary="Geração por dia", tags=["Usina"])
def get_diario(dias: int = Query(default=90, ge=1, le=800)) -> dict:
    return {"dias": usina.diario(dias)}


@app.get("/v1/usina", summary="Gerado x previsto e diagnóstico", tags=["Usina"])
def get_usina() -> dict:
    return usina.desempenho()


@app.get(
    "/v1/faturas",
    summary="Faturas das casas, totais e economia",
    tags=["Faturas"],
)
def get_faturas() -> dict:
    return faturas.resumo()


TAMANHO_MAX_PDF = 10 * 1024 * 1024


@app.post(
    "/v1/faturas",
    summary="Importa uma fatura da Energisa (PDF)",
    tags=["Faturas"],
)
def importar_fatura(
    arquivo: Optional[UploadFile] = File(default=None, description="PDF da conta"),
    senha: Optional[str] = Form(default=None, description="Senha do PDF, se ele tiver"),
    salvar: str = Form(default="true", description='"false" só lê e devolve os números, sem gravar'),
) -> dict:
    """Lê o PDF em memória e guarda só os números; o arquivo e a senha não são armazenados."""
    if arquivo is None:
        raise HTTPException(status_code=422, detail="Nenhum arquivo foi enviado.")
    conteudo = arquivo.file.read(TAMANHO_MAX_PDF + 1)
    if len(conteudo) > TAMANHO_MAX_PDF:
        raise HTTPException(status_code=413, detail="Conta não importada: o PDF é maior que 10 MB.")
    try:
        f = faturas.ler_pdf(conteudo, (senha or "").strip() or None)
    except faturas.FaturaInvalida as e:
        protegida = isinstance(e, faturas.FaturaProtegida)
        raise HTTPException(status_code=423 if protegida else 422, detail=f"Conta não importada: {e}.")
    salva = salvar.strip().lower() not in ("false", "0")
    situacao = faturas.situacao(f)
    if salva:
        faturas.salvar(f)
    return {"salva": salva, **situacao, **{k: f[k] for k in (
        "uc", "cidade", "papel", "referencia", "vencimento", "valor_total", "consumo_kwh",
        "compensado_kwh", "injetado_kwh", "saldo_kwh", "avisos")}}


@app.delete(
    "/v1/faturas/{uc}/{referencia}",
    summary="Remove uma fatura importada",
    tags=["Faturas"],
)
def excluir_fatura(uc: str, referencia: str) -> dict:
    if not faturas.excluir(uc, referencia):
        raise HTTPException(status_code=404, detail="Fatura não encontrada.")
    return {"ok": True}


# ─── Endpoints de Configuração ───────────────────────────────────────────────

# Campos expostos / editáveis via API
_CONFIG_FIELDS = (
    "INVERTER_IP", "INVERTER_PORT", "LOGGER_SN",
    "MB_SLAVE_ID",
    "INTERVALO_NORMAL_S", "INTERVALO_NOTURNO_S",
    "WS_ENABLED", "WS_SERVER_URL", "WS_SECRET_TOKEN",
    "API_HOST", "API_PORT",
    # Banco de dados
    "DB_PATH",
    # Sistema
    "SYSTEM_START_DATE",
    # Telegram
    "TELEGRAM_ENABLED", "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "TELEGRAM_COOLDOWN_S",
    # Localização
    "LATITUDE", "LONGITUDE",
    # Blocos Modbus
    "BLOCO_A_START", "BLOCO_A_COUNT",
    "BLOCO_B_START", "BLOCO_B_COUNT",
    "BLOCO_C_START", "BLOCO_C_COUNT",
    # Registradores
    "REG_STATUS", "REG_TEMP", "REG_E_DIA", "REG_E_TOTAL",
    "REG_V_PV1", "REG_I_PV1", "REG_V_PV2", "REG_I_PV2",
    "REG_V_L1",  "REG_V_L2",  "REG_V_L3",
    "REG_I_L1",  "REG_I_L2",  "REG_I_L3",
    "REG_F_GRID", "REG_P_TOTAL", "REG_PF",
)

# Mapa: chave JSON (frontend) → atributo em config.py (Python)
_JSON_TO_CONF: dict = {
    "inverter_ip":       "INVERTER_IP",
    "inverter_port":     "INVERTER_PORT",
    "logger_sn":         "LOGGER_SN",
    "mb_slave_id":       "MB_SLAVE_ID",
    "intervalo_normal":  "INTERVALO_NORMAL_S",
    "intervalo_noturno": "INTERVALO_NOTURNO_S",
    "ws_enabled":        "WS_ENABLED",
    "ws_server_url":     "WS_SERVER_URL",
    "ws_secret_token":   "WS_SECRET_TOKEN",
    "api_host":          "API_HOST",
    "api_port":          "API_PORT",
    # Banco de dados
    "db_path":                     "DB_PATH",
    # Sistema
    "system_start_date":           "SYSTEM_START_DATE",
    # Telegram
    "telegram_enabled":            "TELEGRAM_ENABLED",
    "telegram_bot_token":          "TELEGRAM_BOT_TOKEN",
    "telegram_chat_id":            "TELEGRAM_CHAT_ID",
    "telegram_cooldown_s":         "TELEGRAM_COOLDOWN_S",
    # Localização
    "latitude":                    "LATITUDE",
    "longitude":                   "LONGITUDE",
    # Blocos Modbus
    "bloco_a_start":     "BLOCO_A_START",
    "bloco_a_count":     "BLOCO_A_COUNT",
    "bloco_b_start":     "BLOCO_B_START",
    "bloco_b_count":     "BLOCO_B_COUNT",
    "bloco_c_start":     "BLOCO_C_START",
    "bloco_c_count":     "BLOCO_C_COUNT",
    # Registradores
    "reg_status":        "REG_STATUS",
    "reg_temp":          "REG_TEMP",
    "reg_e_dia":         "REG_E_DIA",
    "reg_e_total":       "REG_E_TOTAL",
    "reg_v_pv1":         "REG_V_PV1",
    "reg_i_pv1":         "REG_I_PV1",
    "reg_v_pv2":         "REG_V_PV2",
    "reg_i_pv2":         "REG_I_PV2",
    "reg_v_l1":          "REG_V_L1",
    "reg_v_l2":          "REG_V_L2",
    "reg_v_l3":          "REG_V_L3",
    "reg_i_l1":          "REG_I_L1",
    "reg_i_l2":          "REG_I_L2",
    "reg_i_l3":          "REG_I_L3",
    "reg_f_grid":        "REG_F_GRID",
    "reg_p_total":       "REG_P_TOTAL",
    "reg_pf":            "REG_PF",
}
_CONF_TO_JSON: dict = {v: k for k, v in _JSON_TO_CONF.items()}

# Nunca voltam para o navegador nem aparecem nos logs
_SEGREDOS = {"ws_secret_token", "telegram_bot_token"}


def _current_config() -> dict:
    """Lê os valores atuais do módulo config e os serializa em formato JSON."""
    atual = {_CONF_TO_JSON[k]: getattr(config, k) for k in _CONFIG_FIELDS}
    return {k: "" if k in _SEGREDOS else v for k, v in atual.items()}


@app.get(
    "/v1/config",
    summary="Configuração atual do sistema",
    tags=["Configuração"],
    dependencies=[Depends(exigir_master)],
)
def get_config() -> dict:
    """
    Retorna os valores atualmente carregados em memória de `config.py`.
    Útil para inicializar o formulário de configuração no frontend.
    """
    return _current_config()


class ConfigPayload(BaseModel):
    inverter_ip:       Optional[str]   = None
    inverter_port:     Optional[int]   = None
    logger_sn:         Optional[int]   = None
    mb_slave_id:       Optional[int]   = None
    intervalo_normal:  Optional[int]   = None
    intervalo_noturno: Optional[int]   = None
    ws_enabled:        Optional[bool]  = None
    ws_server_url:     Optional[str]   = None
    ws_secret_token:   Optional[str]   = None
    api_host:          Optional[str]   = None
    api_port:          Optional[int]   = None
    # Banco de dados
    db_path:                     Optional[str]   = None
    # Sistema
    system_start_date:           Optional[str]   = None
    # Telegram
    telegram_enabled:            Optional[bool]  = None
    telegram_bot_token:          Optional[str]   = None
    telegram_chat_id:            Optional[str]   = None
    telegram_cooldown_s:         Optional[int]   = None
    # Localização
    latitude:                    Optional[float] = None
    longitude:                   Optional[float] = None
    # Blocos Modbus
    bloco_a_start:     Optional[int]   = None
    bloco_a_count:     Optional[int]   = None
    bloco_b_start:     Optional[int]   = None
    bloco_b_count:     Optional[int]   = None
    bloco_c_start:     Optional[int]   = None
    bloco_c_count:     Optional[int]   = None
    # Registradores
    reg_status:        Optional[int]   = None
    reg_temp:          Optional[int]   = None
    reg_e_dia:         Optional[int]   = None
    reg_e_total:       Optional[int]   = None
    reg_v_pv1:         Optional[int]   = None
    reg_i_pv1:         Optional[int]   = None
    reg_v_pv2:         Optional[int]   = None
    reg_i_pv2:         Optional[int]   = None
    reg_v_l1:          Optional[int]   = None
    reg_v_l2:          Optional[int]   = None
    reg_v_l3:          Optional[int]   = None
    reg_i_l1:          Optional[int]   = None
    reg_i_l2:          Optional[int]   = None
    reg_i_l3:          Optional[int]   = None
    reg_f_grid:        Optional[int]   = None
    reg_p_total:       Optional[int]   = None
    reg_pf:            Optional[int]   = None


@app.post(
    "/v1/config",
    summary="Atualiza configuração em memória e no banco",
    tags=["Configuração"],
    dependencies=[Depends(exigir_master)],
)
def post_config(payload: ConfigPayload) -> dict:
    """
    Aplica os valores recebidos ao módulo `config` em memória (hot-reload)
    e persiste as alterações no banco de dados SQLite.

    Retorna a configuração completa após as alterações.
    """
    updates = payload.model_dump(exclude_none=True)
    changed = []

    for json_key, value in updates.items():
        conf_key = _JSON_TO_CONF.get(json_key)
        
        # Segredo em branco no formulário significa "manter o atual"
        if json_key in _SEGREDOS and not value:
            continue

        if conf_key and hasattr(config, conf_key):
            # Atualiza em memória
            setattr(config, conf_key, value)
            
            # Persiste no banco de dados
            try:
                db.salvar_config(json_key, value)
                changed.append(json_key)
                logger.info("Config atualizado e salvo: %s", conf_key)
            except Exception as e:
                logger.error("Erro ao persistir config %s: %s", json_key, str(e))

    return {"updated": changed, "config": _current_config()}


@app.post(
    "/v1/telegram/test",
    summary="Envia mensagem de teste via Telegram",
    tags=["Configuração"],
    dependencies=[Depends(exigir_master)],
)
def telegram_test() -> dict:
    """
    Envia uma mensagem de teste ao chat configurado para validar o token e o chat_id.
    """
    if not getattr(config, "TELEGRAM_ENABLED", False):
        raise HTTPException(status_code=400, detail="Telegram desabilitado. Habilite em Configurações.")
    token = getattr(config, "TELEGRAM_BOT_TOKEN", "")
    chat  = getattr(config, "TELEGRAM_CHAT_ID",    "")
    if not token or not chat:
        raise HTTPException(status_code=400, detail="BOT_TOKEN ou CHAT_ID não configurados.")
    ok = tg.send_message(
        "🔔 *Teste de Notificação SolarBridge*\n"
        "Se você recebeu esta mensagem, o Telegram está configurado corretamente! ✅",
        bot_token=token,
        chat_id=chat,
    )
    if ok:
        return {"ok": True, "message": "Mensagem enviada com sucesso!"}
    raise HTTPException(status_code=502, detail="Falha ao enviar mensagem. Verifique token e chat_id.")


@app.get(
    "/v1/monthly_avg",
    summary="Média de geração mensal (kWh/mês)",
    tags=["Telemetria"],
)
def get_monthly_avg() -> dict:
    """
    Calcula a média de geração mensal usando duas estratégias complementares:

    Estratégia A — e_dia por dia (mais precisa):
      Para cada dia completo passado (excluindo hoje), pega MAX(e_dia).
      Usa quando há pelo menos 1 dia completo no banco.

    Estratégia B — e_total acumulado (fallback):
      Quando o banco só tem dados do dia atual, usa o e_total do inversor
      (acumulador vitalício) dividido pelo número de dias desde SYSTEM_START_DATE.
      O e_total já contém toda a geração histórica, mesmo antes do banco existir.
    """
    import sqlite3
    from datetime import date

    start_str = getattr(config, "SYSTEM_START_DATE", None)
    if not start_str:
        raise HTTPException(status_code=400, detail="SYSTEM_START_DATE não configurado.")

    try:
        start_date = date.fromisoformat(start_str)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"SYSTEM_START_DATE inválido: {start_str}")

    today     = date.today()
    yesterday = today - timedelta(days=1)

    db_path = getattr(config, "DB_PATH", "solar.db")
    try:
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        cur = conn.cursor()

        # ── Estratégia A: dias completos via e_dia ────────────────────────
        cur.execute(
            """
            SELECT
                date(timestamp) AS dia,
                MAX(e_dia)      AS kwh_dia
            FROM telemetria_solar
            WHERE date(timestamp) >= ?
              AND date(timestamp) <= ?
            GROUP BY date(timestamp)
            HAVING MAX(e_dia) > 0
            ORDER BY dia
            """,
            (start_date.isoformat(), yesterday.isoformat())
        )
        rows = cur.fetchall()

        if rows:
            # Temos dias completos — cálculo preciso
            days_counted = len(rows)
            total_kwh    = round(sum(r["kwh_dia"] for r in rows), 2)
            avg_day      = round(total_kwh / days_counted, 3)
            avg_month    = round(avg_day * 30.4375, 2)
            months_detail: dict = {}
            for r in rows:
                ym = r["dia"][:7]
                months_detail[ym] = round(months_detail.get(ym, 0) + r["kwh_dia"], 2)
            conn.close()
            return {
                "avg_kwh_per_month": avg_month,
                "avg_kwh_per_day":   avg_day,
                "total_kwh":         total_kwh,
                "days_counted":      days_counted,
                "start_date":        start_str,
                "last_day":          rows[-1]["dia"],
                "months_detail":     months_detail,
                "method":            "e_dia",
            }

        # ── Estratégia B: e_total acumulado do inversor ───────────────────
        # O e_total é o acumulador vitalício — inclui geração antes do banco existir.
        # Subtrai e_dia de hoje (dia incompleto) para ter só os dias completos.
        cur.execute(
            "SELECT MAX(e_total) AS e_total, MAX(e_dia) AS e_dia_hoje FROM telemetria_solar"
        )
        row = cur.fetchone()
        conn.close()

        e_total    = row["e_total"]    if row else None
        e_dia_hoje = row["e_dia_hoje"] if row else 0.0

        if not e_total or e_total <= 0:
            return {
                "avg_kwh_per_month": None,
                "avg_kwh_per_day":   None,
                "total_kwh":         None,
                "days_counted":      0,
                "start_date":        start_str,
                "note":              "Sem dados suficientes no banco ainda.",
            }

        # Dias completos: de start_date até ontem inclusive
        # (today - start_date).days = 222 → não inclui hoje
        days_since_start = max((today - start_date).days, 1)

        # Total dos dias completos = e_total menos o que foi gerado hoje (parcial)
        total_completo = max(e_total - (e_dia_hoje or 0.0), 0.0)
        avg_day   = round(total_completo / days_since_start, 3)
        avg_month = round(avg_day * 30.4375, 2)

        return {
            "avg_kwh_per_month": avg_month,
            "avg_kwh_per_day":   avg_day,
            "total_kwh":         round(total_completo, 2),
            "days_counted":      days_since_start,
            "start_date":        start_str,
            "last_day":          yesterday.isoformat(),
            "months_detail":     {},
            "method":            "e_total",
            "note":              f"Estimativa via e_total ({e_total:.1f} - {e_dia_hoje:.1f} kWh hoje = {total_completo:.1f} kWh ÷ {days_since_start} dias)",
        }

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erro no banco: {str(e)}")


@app.post(
    "/v1/test_connection",
    summary="Testa a conexão com o inversor",
    tags=["Configuração"],
    dependencies=[Depends(exigir_master)],
)
def test_connection(payload: ConfigPayload) -> dict:
    """
    Tenta estabelecer uma conexão Modbus TCP via SolarmanV5 com os parâmetros
    fornecidos no payload. Tenta ler o código de status (reg 59) para validar.
    """
    try:
        # Usa os valores do payload ou os atuais do config.py se omitidos
        ip     = payload.inverter_ip or config.INVERTER_IP
        port   = payload.inverter_port or config.INVERTER_PORT
        sn     = payload.logger_sn or config.LOGGER_SN
        slave  = payload.mb_slave_id if payload.mb_slave_id is not None else config.MB_SLAVE_ID

        logger.info("Testando conexão: IP=%s, Port=%s, SN=%s, Slave=%d", ip, port, sn, slave)

        modbus = PySolarmanV5(
            address=ip,
            serial=sn,
            port=port,
            mb_slave_id=slave,
            verbose=False,
            auto_reconnect=False,
            socket_timeout=10
        )

        # Tenta ler um registrador básico (Status do Inversor - Reg 59)
        # Se falhar aqui, a conexão ou o SN estão incorretos.
        try:
            val = modbus.read_input_registers(register_addr=59, quantity=1)
            return {
                "success": True,
                "message": f"Conexão estabelecida com sucesso! Status lido: {val[0]}",
            }
        except Exception as e:
            return {
                "success": False,
                "message": f"Erro ao ler registrador: {str(e)}",
            }
        finally:
            # Tenta fechar o socket de forma limpa
            try:
                modbus.sock.close()
            except:
                pass

    except Exception as e:
        logger.error("Falha no teste de conexão: %s", str(e))
        return {
            "success": False,
            "message": f"Falha na conexão: {str(e)}",
        }


@app.post(
    "/v1/test_ws",
    summary="Testa conexão com servidor WebSocket",
    tags=["Configuração"],
    dependencies=[Depends(exigir_master)],
)
async def test_ws(payload: ConfigPayload) -> dict:
    """
    Tenta abrir uma conexão com o servidor WebSocket configurado.
    """
    url = payload.ws_server_url or config.WS_SERVER_URL
    token = payload.ws_secret_token or config.WS_SECRET_TOKEN

    if not url:
        return {"success": False, "message": "URL do WebSocket não configurada."}

    try:
        # Cabeçalho de autorização (mesmo padrão usado no ws_client.py)
        headers = {"Authorization": f"Bearer {token}"} if token else {}

        # Tenta conectar com timeout de 5 segundos
        async with websockets.connect(url, extra_headers=headers, open_timeout=5) as ws:
            # Se conectou, tenta enviar um ping rápido
            await ws.ping()
            return {
                "success": True,
                "message": f"Conectado com sucesso ao servidor WebSocket.",
            }
    except Exception as e:
        logger.error("Falha no teste de WebSocket: %s", str(e))
        return {
            "success": False,
            "message": f"Erro de conexão: {str(e)}",
        }


# ─── Alertas ──────────────────────────────────────────────────────────────────

_MAIOR_ID = 2**63 - 1  # o maior número que o SQLite guarda


@app.get(
    "/v1/alertas",
    summary="Lista alertas registrados",
    tags=["Alertas"],
)
def listar_alertas(
    apenas_nao_lidos: bool = Query(False, description="Retorna apenas alertas não lidos"),
    apenas_ativos: bool = Query(False, description="Retorna apenas alertas não resolvidos"),
    limite: int = Query(100, ge=1, le=500, description="Máximo de registros"),
    depois_de: Optional[int] = Query(
        None, ge=0, le=_MAIOR_ID,
        description="Só os de id maior que este, do menor para o maior, inclusive resolvidos e lidos",
    ),
    ids: Optional[str] = Query(None, max_length=1000, description="Só estes ids, separados por vírgula (até 50)"),
) -> dict:
    """`banco_id` e `maior_id` permitem ao celular perceber que o banco foi recriado ou restaurado."""
    lista = None
    if ids is not None:
        try:
            lista = sorted({int(i) for i in ids.split(",") if i.strip()})
        except ValueError:
            raise HTTPException(status_code=422, detail="Os ids dos avisos precisam ser números separados por vírgula.")
        if len(lista) > 50:
            raise HTTPException(status_code=422, detail="Peça no máximo 50 avisos por vez.")
        if any(not 0 <= i <= _MAIOR_ID for i in lista):
            raise HTTPException(status_code=422, detail="Um dos ids pedidos não é um número de aviso válido.")
        limite = 50
    try:
        # Antes da lista: um aviso criado no meio não pode aparecer em maior_id sem estar na lista
        situacao = db.situacao_alertas()
        alertas = db.obter_alertas(
            apenas_nao_lidos=apenas_nao_lidos,
            apenas_ativos=apenas_ativos,
            limite=limite,
            depois_de=depois_de,
            ids=lista,
        )
        total_nao_lidos = db.contar_nao_lidos()
        return {"alertas": alertas, "total_nao_lidos": total_nao_lidos, **situacao}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erro no banco: {str(e)}")


@app.get(
    "/v1/alertas/count",
    summary="Contagem de alertas não lidos",
    tags=["Alertas"],
)
def contar_alertas_nao_lidos() -> dict:
    try:
        count = db.contar_nao_lidos()
        return {"count": count}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erro no banco: {str(e)}")


class MarcarLidoPayload(BaseModel):
    ids: list[int]


@app.post(
    "/v1/alertas/lido",
    summary="Marca alertas como lidos",
    tags=["Alertas"],
)
def marcar_alertas_lidos(payload: MarcarLidoPayload) -> dict:
    try:
        updated = db.marcar_lido(payload.ids)
        return {"updated": updated}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erro no banco: {str(e)}")


@app.post(
    "/v1/alertas/lidos-todos",
    summary="Marca todos os alertas como lidos",
    tags=["Alertas"],
)
def marcar_todos_alertas_lidos() -> dict:
    try:
        updated = db.marcar_todos_lidos()
        return {"updated": updated}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erro no banco: {str(e)}")


# ─── Logs ─────────────────────────────────────────────────────────────────────

@app.get(
    "/v1/logs",
    summary="Lista logs unificados do sistema",
    tags=["Logs"],
)
def listar_logs(
    nivel: Optional[str] = Query(
        default=None,
        description="Nível mínimo: DEBUG, INFO, WARNING, ERROR, CRITICAL",
    ),
    source: Optional[str] = Query(
        default=None,
        description="Filtrar por módulo (ex: collector, api, ws_server)",
    ),
    limite: int = Query(default=200, ge=1, le=1000),
    desde: Optional[str] = Query(default=None, description="ISO 8601: YYYY-MM-DD ou YYYY-MM-DDTHH:MM:SS"),
    ate: Optional[str] = Query(default=None, description="ISO 8601: YYYY-MM-DD ou YYYY-MM-DDTHH:MM:SS"),
    busca: Optional[str] = Query(default=None, description="Substring para busca na mensagem"),
) -> dict:
    """
    Retorna os logs unificados de todos os módulos do sistema
    (api, collector, ws_server, ws_client, db, telegram_notifier…).

    Os logs ficam armazenados na tabela `system_logs` do banco SQLite.
    """
    import log_manager
    try:
        logs = log_manager.obter_logs(
            nivel=nivel,
            source=source,
            limite=limite,
            desde=desde,
            ate=ate,
            busca=busca,
        )
        stats_nivel  = log_manager.contar_logs_por_nivel()
        stats_source = log_manager.contar_logs_por_source()
        sources      = log_manager.obter_sources_disponiveis()
        return {
            "count": len(logs),
            "logs":  logs,
            "stats": {
                "por_nivel":  stats_nivel,
                "por_source": stats_source,
            },
            "sources_disponiveis": sources,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erro ao consultar logs: {str(e)}")


@app.get(
    "/v1/logs/stats",
    summary="Estatísticas rápidas dos logs (últimas 24h)",
    tags=["Logs"],
)
def stats_logs() -> dict:
    """Retorna contagens agrupadas por nível e por source (últimas 24 horas)."""
    import log_manager
    return {
        "por_nivel":  log_manager.contar_logs_por_nivel(),
        "por_source": log_manager.contar_logs_por_source(),
        "sources":    log_manager.obter_sources_disponiveis(),
    }


@app.delete(
    "/v1/logs/purge",
    summary="Remove logs antigos",
    tags=["Logs"],
)
def purge_logs(
    keep_days: int = Query(default=7, ge=1, le=365, description="Manter logs dos últimos N dias"),
) -> dict:
    """Remove logs mais velhos que `keep_days` dias do banco."""
    import log_manager
    deleted = log_manager.limpar_logs(keep_days=keep_days)
    return {"deleted": deleted, "kept_days": keep_days}


@app.post(
    "/v1/logs/frontend",
    summary="Recebe logs do frontend Next.js",
    tags=["Logs"],
)
def receber_log_frontend(
    payload: dict = Body(...),
) -> dict:
    """
    Endpoint para o frontend enviar seus próprios logs (erros, eventos de UI, etc.)
    para o banco unificado.
    """
    import log_manager
    import logging as _logging

    level_str = str(payload.get("level", "INFO")).upper()
    source    = "frontend." + str(payload.get("source", "app"))
    message   = str(payload.get("message", ""))

    if not message:
        raise HTTPException(status_code=400, detail="Campo 'message' obrigatório.")

    level_int = log_manager.NIVEL_MAP.get(level_str, _logging.INFO)
    frontend_logger = _logging.getLogger(source)
    frontend_logger.log(level_int, message)

    return {"ok": True}


# ─── Entrypoint ───────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "api:app",
        host=API_HOST,
        port=API_PORT,
        reload=False,
    )
