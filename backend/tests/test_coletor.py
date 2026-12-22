"""As regras de aviso do coletor, com relógio, inversor e rede de mentira."""

import random
import sqlite3
from datetime import timedelta

import pytest
from pysolarmanv5 import V5FrameError

from conftest import DESLIGADO, HOJE, MUDO, hora, quando


def leituras(mundo):
    with sqlite3.connect(mundo.db.DB_PATH) as c:
        return [quando(r[0]) for r in c.execute("SELECT timestamp FROM telemetria_solar ORDER BY id")]


# ─── Corrente no limite ───────────────────────────────────────────────────────

def test_corrente_oscilando_no_limite(mundo):
    """25,9/26,1 A por 30 minutos: um aviso, de atenção, e uma mensagem."""
    mundo.com_telegram().rodar(
        hora(11), hora(11, 30), lambda t: {"i_pv1": 26.1 if t.second // 10 % 2 else 25.9})
    [a] = mundo.alertas()
    assert (a["alert_id"], a["severity"], a["resolved"]) == ("i_pv1_limite", "warning", 0)
    assert "26,1 A de 26 A" in a["message"] and "Não é perigoso" in a["message"]
    assert a["ocorrencias"] == 1 and quando(a["ultima_vez"]) > hora(11, 28)
    assert len(mundo.enviadas) == 1


def test_corrente_no_limite_uma_vez_por_dia(mundo):
    limite = lambda t: {"i_pv1": 26.1 if t.hour in (10, 12) else 20.0}
    mundo.passo(20).rodar(hora(9, 50), hora(11, 30), limite)
    mundo.rodar(hora(11, 30), hora(13, 30), limite)  # o coletor reiniciou no meio do dia
    assert [(a["alert_id"], a["resolved"]) for a in mundo.alertas()] == [("i_pv1_limite", 1)]
    mundo.rodar(hora(9, 50, 22), hora(10, 30, 22), limite)
    assert len(mundo.alertas("i_pv1_limite")) == 2


def test_limite_vem_da_configuracao(mundo, monkeypatch):
    monkeypatch.setattr(mundo.config, "USINA_I_MAX_MPPT_A", 30.0)
    mundo.rodar(hora(11), hora(11, 10), lambda t: {"i_pv1": 28.0})
    assert mundo.alertas() == []


# ─── Falha declarada ──────────────────────────────────────────────────────────

def test_falha_de_5_minutos(mundo):
    for codigo in (3, 5):
        falha = lambda t: {"status": codigo if hora(10, 10) <= t < hora(10, 15) else 2}
        mundo.rodar(hora(10), hora(10, 30), falha)
        [a] = mundo.alertas("fault")
        assert a["severity"] == "critical" and f"Código {codigo}" in a["message"]
        assert quando(a["timestamp"]) - hora(10, 10) <= timedelta(seconds=15)  # sem espera
        assert timedelta(minutes=2) < quando(a["resolved_at"]) - hora(10, 15) < timedelta(minutes=4)
        with sqlite3.connect(mundo.db.DB_PATH) as c:
            c.execute("DELETE FROM alertas")


def test_falha_que_vai_e_volta(mundo):
    """Entra e sai da falha a cada 4 minutos por 1 hora: a mesma linha é reaberta."""
    mundo.com_telegram().rodar(hora(10), hora(11), lambda t: {"status": 3 if t.minute % 8 < 4 else 2})
    [a] = mundo.alertas("fault")
    assert a["ocorrencias"] == 8
    assert len(mundo.enviadas) <= 5  # um aviso a cada 30 min, no máximo, e a volta de cada um


def test_codigo_desconhecido(mundo):
    mundo.rodar(hora(10), hora(10, 10), lambda t: {"status": 4})
    [a] = mundo.alertas()
    assert (a["alert_id"], a["severity"]) == ("fault_unknown", "warning") and "Código 4" in a["message"]
    assert quando(a["timestamp"]) >= hora(10, 1)


def test_codigo_desconhecido_passageiro(mundo):
    mundo.rodar(hora(10), hora(10, 10), lambda t: {"status": 4 if t.minute == 5 and t.second < 30 else 2})
    assert mundo.alertas() == []


# ─── Temperatura, tensão e frequência ─────────────────────────────────────────

def test_temperatura_oscilando(mundo):
    mundo.rodar(hora(12), hora(12, 20), lambda t: {"temp": 76.0 if t.second // 10 % 2 else 74.0})
    assert [(a["alert_id"], a["severity"]) for a in mundo.alertas()] == [("temp_crit", "critical")]


def test_temperatura_sai_com_folga(mundo):
    """Passa de 65, desce a 62 (ainda não é normal) e só encerra 3 min depois de baixar de 60."""
    temp = lambda t: 66.0 if t < hora(12, 5) else 62.0 if t < hora(12, 20) else 55.0
    mundo.rodar(hora(12), hora(12, 30), lambda t: {"temp": temp(t)})
    [a] = mundo.alertas()
    assert a["alert_id"] == "temp_warn"
    assert timedelta(minutes=3) <= quando(a["resolved_at"]) - hora(12, 20) < timedelta(minutes=4)


def test_pico_curto_nao_avisa(mundo):
    """Uma leitura fora do normal por minuto não é um problema que dura."""
    pico = lambda t: {"temp": 80.0, "v_l1": 241.0, "f_grid": 61.0, "i_pv1": 27.0} if t.second < 10 else {}
    mundo.rodar(hora(12), hora(12, 20), pico)
    assert mundo.alertas() == []


def test_tensao_alta_e_depois_fora_da_rede(mundo):
    """240 V por 3 min e falta luz por 1 h: a tensão não fica ativa, ninguém diz que voltou ao normal e a falta de geração vira um aviso só."""
    def cen(t):
        return {"v_l1": 240.0} if t < hora(10, 3) else {"v_l1": 0.0, "p": 0, "i_pv1": 0, "status": 1}
    mundo.com_telegram().rodar(hora(10), hora(11), cen)
    assert [(a["alert_id"], a["resolved"]) for a in mundo.alertas()] == [("v_grid_high", 1), ("sem_producao", 0)]
    assert mundo.enviadas and not any("voltou" in m for m in mundo.enviadas)


def test_tensao_baixa_toma_o_lugar_da_alta(mundo):
    mundo.com_telegram().rodar(hora(10), hora(10, 7), lambda t: {"v_l1": 240.0 if t < hora(10, 5) else 190.0})
    assert [(a["alert_id"], a["resolved"]) for a in mundo.alertas()] == [("v_grid_high", 1), ("v_grid_low", 0)]
    assert len(mundo.enviadas) == 2 and not any("voltou" in m for m in mundo.enviadas)


def test_tensao_normal_com_a_usina_gerando(mundo):
    """A própria usina empurra a tensão até perto de 237 V: acontece todo dia e não é aviso."""
    mundo.rodar(hora(10), hora(10, 30), lambda t: {"v_l1": 237.0})
    assert mundo.alertas() == []


def liga_e_desliga(rua, por_kw):
    """O inversor sobe 100 W por segundo, empurra a tensão da rua, desliga em 242 V e religa 190 s depois."""
    estado = {"p": 0.0, "volta": None, "visto": None, "vezes": 0}

    def cen(t):
        passou = (t - estado["visto"]).total_seconds() if estado["visto"] else 0
        estado["visto"] = t
        if estado["volta"] and t < estado["volta"]:
            return {"v_l1": rua, "p": 0, "i_pv1": 0.0, "status": 1}
        estado["volta"] = None
        estado["p"] = min(estado["p"] + 100 * passou, 8500)
        v = rua + por_kw * estado["p"] / 1000
        if v > 242:
            estado.update(p=0.0, volta=t + timedelta(seconds=190), vezes=estado["vezes"] + 1)
            return {"v_l1": rua, "p": 0, "i_pv1": 0.0, "status": 1}
        return {"v_l1": v, "p": int(estado["p"]), "i_pv1": 20.0}
    return cen, estado


def test_desligamentos_seguidos_por_tensao_alta(mundo):
    """Cada volta passa poucos segundos acima de 238 V e cada parada dura 3 min: o aviso tem de sair na primeira e ficar aberto."""
    cen, estado = liga_e_desliga(rua=231.5, por_kw=1.3)
    mundo.com_telegram().rodar(hora(10), hora(11), cen)
    [a] = mundo.alertas()
    assert estado["vezes"] >= 5
    assert (a["alert_id"], a["severity"], a["resolved"]) == ("v_grid_high", "warning", 0)
    assert quando(a["timestamp"]) < hora(10, 5)
    assert "242 V" in a["message"] and "e ele parou de gerar" in mundo.enviadas[0]
    assert not any("voltou" in m for m in mundo.enviadas)


def test_tensao_alta_so_acaba_com_a_usina_gerando(mundo):
    """Desligado, a tensão cai: não é o fim do problema. O fim é gerar por 3 min com ela normal."""
    def cen(t):
        if t < hora(10, 3):
            return {"v_l1": 240.0}
        return {"v_l1": 231.0, "p": 0, "i_pv1": 0.0, "status": 1} if t < hora(10, 13) else {"v_l1": 230.0}
    mundo.com_telegram().rodar(hora(10), hora(10, 30), cen)
    [a] = mundo.alertas()
    assert hora(10, 1) <= quando(a["timestamp"]) < hora(10, 2)
    assert hora(10, 16) <= quando(a["resolved_at"]) < hora(10, 17)
    assert ["voltou ao normal" in m for m in mundo.enviadas] == [False, True]


def test_parado_com_tensao_normal_nao_e_tensao_alta(mundo):
    mundo.rodar(hora(10), hora(10, 14), lambda t: {"v_l1": 231.0} if t < hora(10, 2) else {"v_l1": 229.0, "p": 0, "i_pv1": 0.0})
    assert mundo.alertas() == []


def test_parado_com_a_rede_fora_do_normal_diz_o_motivo(mundo):
    mundo.rodar(hora(10), hora(10, 30), lambda t: {"v_l1": 110.0, "p": 0, "i_pv1": 0.0, "status": 1})
    [baixa, parada] = mundo.alertas()
    assert (baixa["alert_id"], parada["alert_id"]) == ("v_grid_low", "sem_producao")
    assert "tensão da rede está fora do normal" in parada["message"] and "instalador" not in parada["message"]


def test_frequencia(mundo):
    mundo.rodar(hora(10), hora(10, 20), lambda t: {"f_grid": 60.7 if t.minute < 5 else 60.45 if t.minute < 10 else 60.0})
    [a] = mundo.alertas()
    assert a["alert_id"] == "freq" and hora(10, 13) <= quando(a["resolved_at"]) < hora(10, 14)


# ─── Sol e nada saindo ────────────────────────────────────────────────────────

def test_sem_producao_disjuntor(mundo):
    parado = {"v_l1": 0.0, "f_grid": 0.0, "p": 0, "i_pv1": 0.0}
    for codigo in (0, 1, 2):
        mundo.rodar(hora(10), hora(10, 30), lambda t: {**parado, "status": codigo})
        [a] = mundo.alertas()
        assert (a["alert_id"], a["severity"]) == ("sem_producao", "critical") and "disjuntor" in a["message"]
        assert hora(10, 15) <= quando(a["timestamp"]) < hora(10, 16)
        with sqlite3.connect(mundo.db.DB_PATH) as c:
            c.execute("DELETE FROM alertas")


def test_sem_producao_com_a_rede_ligada(mundo):
    mundo.rodar(hora(10), hora(10, 30), lambda t: {"p": 0, "i_pv1": 0.0, "status": 2})
    [a] = mundo.alertas()
    assert a["alert_id"] == "sem_producao" and "a rede está ligada" in a["message"]


def test_amanhecer_sem_gerar_nao_avisa_cedo(mundo):
    """Placas com tensão e 0 W antes do sol firme é normal; se continuar, conta a partir dele."""
    das, _ = mundo.sol.firme(HOJE)
    mundo.passo(10).rodar(hora(5), hora(7), lambda t: {"p": 0, "i_pv1": 0.0, "status": 1})
    [a] = mundo.alertas()
    assert timedelta(minutes=15) <= quando(a["timestamp"]) - das < timedelta(minutes=16)


# ─── Leituras espaçadas ou com falhas ─────────────────────────────────────────

PARADA = {"v_l1": 0.0, "f_grid": 0.0, "p": 0, "i_pv1": 0.0, "status": 1}


@pytest.mark.parametrize("intervalo", [30, 60, 300])
def test_intervalo_diurno_maior(mundo, monkeypatch, intervalo):
    """O "Intervalo diurno" da configuração vai até 300 s: os avisos saem e encerram mesmo assim, com o do banco em 10 s."""
    monkeypatch.setattr(mundo.config, "INTERVALO_NORMAL_S", intervalo)
    mundo.rodar(hora(10), hora(10, 45), lambda t: {**PARADA, "temp": 85.0, "status": 3} if t < hora(10, 25) else {})
    folga = timedelta(seconds=2 * intervalo + 10)
    for alert_id, espera in (("fault", 0), ("temp_crit", 1), ("sem_producao", 15)):
        [a] = mundo.alertas(alert_id)
        assert timedelta(minutes=espera) <= quando(a["timestamp"]) - hora(10) <= timedelta(minutes=espera) + folga
        assert a["resolved"] and timedelta(minutes=3) <= quando(a["resolved_at"]) - hora(10, 25) <= timedelta(minutes=3) + folga
    assert len(mundo.alertas()) == 3


@pytest.mark.parametrize("falha, a_cada_min", [(DESLIGADO, 10), (DESLIGADO, 14), (MUDO, 10), (DESLIGADO, 1)])
def test_leitura_que_falha_nao_zera_a_contagem(mundo, falha, a_cada_min):
    """Usina parada e quente, com uma leitura (e a reconexão) falhando de vez em quando."""
    falha_s = 20 if falha == MUDO else 5
    mundo.rodar(hora(8), hora(8, 20), lambda t:
                falha if t.minute % a_cada_min == 0 and t.second < falha_s else {**PARADA, "temp": 85.0})
    assert sum("Sem resposta" in m for m in mundo.logs) >= 1
    for alert_id, espera in (("temp_crit", 1), ("sem_producao", 15)):
        [a] = mundo.alertas(alert_id)
        assert timedelta(minutes=espera) <= quando(a["timestamp"]) - hora(8) <= timedelta(minutes=espera + 1, seconds=30)
    assert len(mundo.alertas()) == 2


def test_silencio_longo_zera_a_contagem(mundo):
    """Quente antes e depois de 4 min sem leitura: não dá para dizer que ficou quente o tempo todo."""
    def cen(t):
        return DESLIGADO if hora(12, 1) <= t < hora(12, 5) else {"temp": 80.0 if t.minute in (0, 5) and t.second < 40 else 50.0}
    mundo.rodar(hora(12), hora(12, 10), cen)
    assert mundo.alertas() == []


# ─── Comunicação ──────────────────────────────────────────────────────────────

def test_queda_de_3_minutos(mundo):
    mundo.com_telegram().rodar(
        hora(9, 50), hora(10, 20), lambda t: DESLIGADO if hora(10) <= t < hora(10, 3) else {})
    assert mundo.alertas() == [] and mundo.enviadas == []
    ts = leituras(mundo)
    assert max(b - a for a, b in zip(ts, ts[1:])) < timedelta(minutes=4)


def test_queda_que_comeca_de_noite(mundo):
    """O inversor dorme e não volta no dia seguinte: um aviso, depois de o sol firmar."""
    mundo.com_telegram().rodar(
        hora(17, 30), hora(20, 0, 22), lambda t: {} if t < hora(18, 5) else DESLIGADO)
    [a] = mundo.alertas()
    das, _ = mundo.sol.firme(HOJE + timedelta(days=1))
    assert (a["alert_id"], a["severity"]) == ("offline", "critical")
    assert timedelta(minutes=5) <= quando(a["timestamp"]) - das < timedelta(minutes=6)
    assert "21/12 às 18:04" in a["message"]  # a última leitura
    assert 1 <= len(mundo.enviadas) <= 2


def test_queda_de_noite_por_varios_dias(mundo):
    """Mais de um dia sem voltar continua sendo um aviso; ao voltar, ele encerra."""
    mundo.rodar(hora(20), hora(8, 0, 23), lambda t: DESLIGADO if t < hora(7, 0, 23) else {})
    [a] = mundo.alertas()
    assert a["alert_id"] == "offline" and hora(7, 0, 23) <= quando(a["resolved_at"]) < hora(7, 1, 23)


def _queda_de_uma_hora(mundo, falha):
    mundo.rodar(hora(9, 50), hora(11, 10), lambda t: falha if hora(10) <= t < hora(11) else {})
    [a] = mundo.alertas()
    assert a["alert_id"] == "offline"
    assert timedelta(minutes=5) <= quando(a["timestamp"]) - hora(10) < timedelta(minutes=6, seconds=30)
    assert timedelta() <= quando(a["resolved_at"]) - hora(11) < timedelta(minutes=1)


def test_datalogger_mudo(mundo):
    """Aceita a conexão e não responde: o erro (queue.Empty) não tem texto, mas o tipo aparece no log."""
    _queda_de_uma_hora(mundo, MUDO)
    assert any("Empty" in m for m in mundo.logs)
    assert sum("Sem resposta" in m for m in mundo.logs) <= 8  # e o log não vira uma enxurrada


def test_quadro_invalido(mundo):
    _queda_de_uma_hora(mundo, V5FrameError("V5 frame contains invalid sequence number"))
    assert any("V5FrameError" in m for m in mundo.logs)


def test_erro_inesperado(mundo):
    _queda_de_uma_hora(mundo, ValueError("resposta estranha"))


def test_reinicio_durante_a_queda(mundo):
    cen = lambda t: DESLIGADO if hora(10) <= t < hora(11, 30) else {}
    mundo.com_telegram().rodar(hora(9, 50), hora(10, 30), cen)
    mundo.rodar(hora(10, 30), hora(11), cen)
    assert [(a["alert_id"], a["resolved"]) for a in mundo.alertas()] == [("offline", 0)]
    mundo.rodar(hora(11, 40), hora(11, 50), cen)  # reinicia de novo, já com o inversor de volta
    [a] = mundo.alertas()
    assert a["resolved"] == 1 and hora(11, 40) <= quando(a["resolved_at"]) < hora(11, 41)
    assert ["voltou a responder" in m for m in mundo.enviadas] == [False, True]


def test_offline_toma_o_lugar_de_sem_dados(mundo):
    mundo.db.inserir_alerta("sem_dados", "critical", "t", "m")
    mundo.rodar(hora(10), hora(10, 10), lambda t: DESLIGADO)
    assert [(a["alert_id"], a["resolved"]) for a in mundo.alertas()] == [("sem_dados", 1), ("offline", 0)]


def test_queda_no_fim_da_tarde(mundo):
    """O inversor dorme mais cedo num fim de tarde escuro: normal."""
    _, ate = mundo.sol.firme(HOJE)
    mundo.rodar(hora(16), hora(19), lambda t: {} if t < ate - timedelta(minutes=4) else DESLIGADO)
    assert mundo.alertas() == []


# ─── Telegram fora do ar ──────────────────────────────────────────────────────

def test_volta_ao_normal_espera_o_telegram(mundo):
    """O problema acaba com o Telegram fora do ar: a mensagem vai depois, com a hora certa, e os outros avisos seguem."""
    def cen(t):  # às 10:25, uma única leitura alta: não é motivo para reabrir
        return {"temp": 80.0 if t < hora(10, 15) or t.minute == 25 and t.second < 10 else 66.0}
    mundo.com_telegram(caiu=lambda t: hora(10, 14) <= t < hora(10, 30)).rodar(hora(10), hora(10, 45), cen)
    grave, leve = mundo.alertas()
    assert (grave["alert_id"], leve["alert_id"]) == ("temp_crit", "temp_warn")
    assert hora(10, 18) <= quando(grave["resolved_at"]) < hora(10, 19) and grave["ocorrencias"] == 1
    assert hora(10, 18) <= quando(leve["timestamp"]) < hora(10, 19)
    [volta] = [m for m in mundo.enviadas if "A temperatura do inversor baixou" in m]
    assert "21/12 10:18" in volta
    fora = [t for t in mundo.tentativas if hora(10, 14) <= t < hora(10, 30)]
    assert 10 <= len(fora) <= 26  # uma por minuto da mensagem que falta, e outra do aviso novo


# ─── Dias comuns ──────────────────────────────────────────────────────────────

def test_noite_normal(mundo):
    mundo.com_telegram().passo(20).rodar(hora(16), hora(8, 0, 22), mundo.dia_de_sol)
    assert mundo.alertas() == []
    assert mundo.enviadas == []
    assert leituras(mundo)[-1] > hora(7, 59, 22)


def test_dia_nublado_normal(mundo):
    """Nuvens pesadas mudando a cada 5 minutos, da madrugada à noite."""
    nuvens = [random.Random(n).uniform(0.05, 0.6) for n in range(24 * 12)]
    mundo.com_telegram().passo(20).rodar(
        hora(4), hora(19), lambda t: mundo.dia_de_sol(t, nuvens[(t.hour * 60 + t.minute) // 5]))
    assert mundo.alertas() == []
    assert mundo.enviadas == []


# ─── Sistema ──────────────────────────────────────────────────────────────────

def test_banco_sem_espaco_nao_para_o_resto(mundo, monkeypatch):
    """A gravação da leitura falha: o ao vivo e os avisos continuam."""
    def cheio(_):
        raise sqlite3.OperationalError("database or disk is full")
    monkeypatch.setattr(mundo.config, "WS_ENABLED", True)
    monkeypatch.setattr(mundo.db, "inserir_telemetria", cheio)
    mundo.rodar(hora(10), hora(10, 5), lambda t: {"status": 3})
    assert len(mundo.ao_vivo) >= 145  # uma a cada 2 s
    assert len(mundo.alertas("fault")) == 1
    assert sum("disk is full" in m for m in mundo.logs) == 1


def test_banco_parado_ainda_manda_telegram(mundo, monkeypatch):
    def cheio(*_):
        raise sqlite3.OperationalError("database or disk is full")
    monkeypatch.setattr(mundo.db, "inserir_alerta", cheio)
    mundo.com_telegram().rodar(hora(10), hora(10, 5), lambda t: {"status": 3})
    assert len(mundo.enviadas) == 1 and "defeito" in mundo.enviadas[0]


def test_sistema_ficou_desligado(mundo):
    """O servidor inteiro ficou sem luz das 9 às 11: fica registrado, já encerrado e sem alarme."""
    mundo.rodar(hora(8, 50), hora(9), lambda t: {})
    mundo.rodar(hora(11), hora(11, 10), lambda t: {})
    [a] = mundo.alertas()
    assert (a["alert_id"], a["severity"], a["resolved"]) == ("fora_do_ar", "info", 1)
    assert "21/12 às 08:59 até 21/12 às 11:00" in a["message"]
    mundo.rodar(hora(11, 11), hora(11, 15), lambda t: {})  # um reinício rápido não conta
    assert len(mundo.alertas()) == 1
