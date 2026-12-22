"""
Testes da leitura das contas de luz. Todas as contas daqui são inventadas.

Rodar na pasta backend: python -m pytest tests/test_faturas.py
"""

import os
import random
import sqlite3
import sys
import tempfile
import threading
from hashlib import md5

os.environ.setdefault("DB_PATH", os.path.join(tempfile.mkdtemp(), "teste.db"))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest

import db
import faturas as F

# ─── Contas inventadas ────────────────────────────────────────────────────────


def historico(ref=(2026, 12), consumo="300,00", meses=13):
    """Do mês da conta para trás, com consumos diferentes entre si."""
    linhas = []
    for i in range(meses):
        n = ref[0] * 12 + ref[1] - 1 - i
        linhas.append([(40, f"{F.MESES_ABREV[n % 12]}/{n // 12 % 100:02d}"), (90, consumo if i == 0 else f"{400 + i},00")])
    return linhas


def item(nome, valor, quant=None, preco=None):
    linha, x = [], 28
    for p in nome.split():
        linha.append((x, p))
        x += 4 * len(p) + 4
    if quant:
        linha += [(160, "KWH"), (187, quant), (215, preco)]
    return linha + [(256, valor)]


def conta(geradora=True):
    """Duas páginas; cada página é uma lista de linhas, e cada linha uma lista de (x, palavra)."""
    credito = "Energia Atv Injetada" + ("" if geradora else " oUC 1")
    p1 = {
        "marca": [(30, "ENERGISA"), (80, "NOTA"), (110, "FISCAL")] + [(150 + 20 * i, "texto") for i in range(20)],
        "cidade": [(30, "VILA"), (52, "TESTE"), (80, "(AG:"), (100, "1)")],
        "codigo": [(200, "CÓDIGO:"), (240, "0001234-5")],
        "total": [(200, "Dezembro"), (240, "/"), (245, "2026"), (280, "10/01/2027"), (330, "R$"), (345, "182,34")],
        "leituras": [(300, "01/11/2026"), (350, "01/12/2026"), (400, "30"), (430, "31/12/2026")],
        "ativa": [(60, "Energia"), (90, "ativa"), (195, "7000"), (225, "7300"), (255, "1"), (300, "300")],
        "injetada": [(60, "Energia"), (90, "injetada"), (195, "1000"), (225, "1250"), (255, "1"), (300, "250")],
        "consumo": item("Consumo em kWh", "300,00", "300,00", "1,000000"),
        "credito": item(credito, "-180,00", "200,00", "0,900000"),
        "fios": item("Ajuste GDII", "50,00", "200,00", "0,250000"),
        "luz": item("CONTRIB ILUM PUBLICA", "12,34"),
    }
    if not geradora:
        del p1["injetada"]
    p2 = {"saldo": [(40, "Saldo"), (70, "Acumulado:"), (120, "1.234")]}
    p2 |= {f"hist{i}": l for i, l in enumerate(historico())}
    return p1, p2


def palavras(pagina):
    return [[{"text": t, "x0": x, "top": 10 * i} for x, t in l] for i, l in enumerate(pagina.values())]


@pytest.fixture
def ler(monkeypatch):
    """Lê a conta sem passar pelo PDF: troca só a parte que abre o arquivo."""
    def _ler(p1, p2=None, imagem=False):
        paginas = [palavras(p) for p in (p1, p2) if p is not None]
        monkeypatch.setattr(F, "_abrir", lambda conteudo, senha: (paginas, imagem))
        return F.ler_pdf(b"")
    return _ler


# ─── PDF de verdade, feito à mão ──────────────────────────────────────────────

_ENCHE = bytes.fromhex("28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A")


def _rc4(chave, dados):
    s, j, saida = list(range(256)), 0, bytearray()
    for i in range(256):
        j = (j + s[i] + chave[i % len(chave)]) % 256
        s[i], s[j] = s[j], s[i]
    i = j = 0
    for b in dados:
        i = (i + 1) % 256
        j = (j + s[i]) % 256
        s[i], s[j] = s[j], s[i]
        saida.append(b ^ s[(s[i] + s[j]) % 256])
    return bytes(saida)


def pdf(*paginas, senha=None, foto=False):
    """Monta um PDF mínimo com as palavras no lugar; com senha, usa a proteção padrão (RC4)."""
    n = len(paginas)
    objs = {1: b"<</Type/Catalog/Pages 2 0 R>>",
            2: b"<</Type/Pages/Count %d/Kids[%s]>>" % (n, b" ".join(b"%d 0 R" % (10 + 2 * i) for i in range(n))),
            3: b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>"}
    fluxos = {4: (b"/Type/XObject/Subtype/Image/Width 1/Height 1/ColorSpace/DeviceGray/BitsPerComponent 8", b"\x80")}
    for i, p in enumerate(paginas):
        texto = b"q 500 0 0 700 40 40 cm /I1 Do Q\n" if foto else b""
        for j, linha in enumerate(p.values()):
            for x, t in linha:
                t = t.replace("(", r"\(").replace(")", r"\)").encode("cp1252")
                texto += b"BT /F1 5 Tf 1 0 0 1 %d %d Tm (%s) Tj ET\n" % (x, 800 - 10 * j, t)
        objs[10 + 2 * i] = (b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents %d 0 R"
                            b"/Resources<</Font<</F1 3 0 R>>/XObject<</I1 4 0 R>>>>>>" % (11 + 2 * i))
        fluxos[11 + 2 * i] = (b"", texto)
    ident, extra, chave = b"0123456789abcdef", b"", None
    if senha:
        cheia = (senha.encode() + _ENCHE)[:32]
        dono = _rc4(md5(cheia).digest()[:5], cheia)
        chave = md5(cheia + dono + (-4).to_bytes(4, "little", signed=True) + ident).digest()[:5]
        objs[5] = b"<</Filter/Standard/V 1/R 2/P -4/O<%s>/U<%s>>>" % (dono.hex().encode(), _rc4(chave, _ENCHE).hex().encode())
        extra = b"/Encrypt 5 0 R"
    for k, (dic, dados) in fluxos.items():
        if chave:
            dados = _rc4(md5(chave + k.to_bytes(3, "little") + b"\0\0").digest()[:10], dados)
        objs[k] = b"<<%s/Length %d>>stream\n%s\nendstream" % (dic, len(dados), dados)
    saida, onde = b"%PDF-1.4\n", {}
    for k in sorted(objs):
        onde[k] = len(saida)
        saida += b"%d 0 obj\n%s\nendobj\n" % (k, objs[k])
    inicio = len(saida)
    saida += b"xref\n0 1\n0000000000 65535 f \n" + b"".join(b"%d 1\n%010d 00000 n \n" % (k, p) for k, p in onde.items())
    return saida + (b"trailer<</Size %d/Root 1 0 R%s/ID[<%s><%s>]>>\nstartxref\n%d\n%%%%EOF" % (
        max(objs) + 1, extra, ident.hex().encode(), ident.hex().encode(), inicio))


CERTO = {
    "uc": "1234", "referencia": "2026-12", "papel": "geradora", "cidade": "Vila Teste",
    "leitura_inicio": "2026-11-01", "leitura_fim": "2026-12-01", "dias": 30, "vencimento": "2027-01-10",
    "valor_total": 182.34, "consumo_kwh": 300, "tarifa": 1, "injetado_kwh": 250, "compensado_kwh": 200,
    "credito_rs": 180, "ajuste_gd_rs": 50, "cip_rs": 12.34, "bandeira_rs": 0, "encargos_rs": 0,
    "outros_rs": 0, "saldo_kwh": 1234, "avisos": [],
}


# ─── Leitura ──────────────────────────────────────────────────────────────────

def test_pdf_completo():
    f = F.ler_pdf(pdf(*conta()))
    assert {k: f[k] for k in CERTO} == CERTO
    assert len(f["historico"]) == 13 and f["historico"]["2026-12"] == 300 and f["historico"]["2025-12"] == 412


def test_palavras_dao_o_mesmo_que_o_pdf(ler):
    assert ler(*conta()) == F.ler_pdf(pdf(*conta()))


def test_casa_que_recebe_credito():
    f = F.ler_pdf(pdf(*conta(geradora=False)))
    assert (f["papel"], f["injetado_kwh"], f["avisos"]) == ("recebedora", None, [])


def test_pdf_com_senha():
    protegido = pdf(*conta(), senha="12345")
    with pytest.raises(F.FaturaProtegida, match="protegido por senha"):
        F.ler_pdf(protegido)
    for errada in ("54321", "çãé", "senha com 😀", "\x00", "9" * 500):
        with pytest.raises(F.FaturaProtegida, match="a senha não abriu"):
            F.ler_pdf(protegido, errada)
    assert F.ler_pdf(protegido, "12345") == F.ler_pdf(pdf(*conta()))
    assert F.ler_pdf(pdf(*conta()), "12345")["avisos"] == []   # senha à toa não atrapalha


@pytest.mark.parametrize("arquivo, trecho", [
    (b"", "danificado"),
    (b"oi" * 500, "danificado"),
    (pdf(*conta())[:900], "danificado"),
    (pdf({}), "em branco"),
    (pdf({}, foto=True), "é uma foto; baixe o PDF original no site ou no aplicativo da Energisa"),
    (pdf({"a": [(30, "Digitalizado"), (90, "ENERGISA")]}, foto=True), "é uma foto"),
    (pdf({"a": [(30, "Recibo"), (90, "qualquer")]}), "não parece ser uma conta da Energisa"),
])
def test_arquivo_que_nao_serve(arquivo, trecho):
    for senha in (None, "123"):
        with pytest.raises(F.FaturaInvalida, match=trecho) as e:
            F.ler_pdf(arquivo, senha)
        assert not isinstance(e.value, F.FaturaProtegida)


def muda(p, linha, de, para):
    """Troca uma palavra; `de` None acrescenta."""
    p[linha] = p[linha] + [para] if de is None else [(x, para if t == de else t) for x, t in p[linha]]


MUDOU = "o desenho da conta mudou"


@pytest.mark.parametrize("trecho, mexe", [
    # o desenho mudou
    (MUDOU + " e não encontrei o código", lambda a, b: a.pop("codigo")),
    (MUDOU + " e não encontrei o mês", lambda a, b: a.pop("total")),
    (MUDOU + " e não encontrei o mês", lambda a, b: muda(a, "total", "Dezembro", "Fatura")),
    (MUDOU + " e não encontrei o mês", lambda a, b: muda(a, "total", "182,34", "18.2,34")),
    (MUDOU + " e não encontrei a linha do consumo", lambda a, b: a.pop("consumo")),
    (MUDOU + " e não encontrei o consumo e a tarifa", lambda a, b: muda(a, "consumo", "1,000000", ".")),
    (MUDOU + " e não encontrei a quantidade", lambda a, b: muda(a, "credito", "200,00", "x")),
    (MUDOU + " e não encontrei a energia injetada", lambda a, b: muda(a, "injetada", "1250", "12a50")),
    # os números não fecham
    ("a soma dos itens", lambda a, b: muda(a, "total", "182,34", "182,43")),
    ("a soma dos itens", lambda a, b: a.pop("luz")),
    ("a soma dos itens", lambda a, b: muda(a, "luz", "12,34", ".")),
    ("consumo vezes a tarifa", lambda a, b: muda(a, "consumo", "1,000000", "1,001000")),
    ("créditos usados vezes o preço", lambda a, b: muda(a, "credito", "200,00", "210,00")),
    ("energia injetada não bate", lambda a, b: muda(a, "injetada", "250", "260")),
    ("energia injetada não bate", lambda a, b: muda(a, "injetada", "1250", "950")),
    ("difere do que está no histórico", lambda a, b: b.update(hist0=[(40, "DEZ/26"), (90, "310,00")])),
    ("créditos usados passam do consumo", lambda a, b: a.update(
        credito=item("Energia Atv Injetada", "-279,00", "310,00", "0,900000"),
        total=[(200, "Dezembro"), (240, "/"), (245, "2026"), (280, "10/01/2027"), (330, "R$"), (345, "83,34")])),
    # datas
    ("a data 00/00/0000 não existe", lambda a, b: muda(a, "leituras", "01/11/2026", "00/00/0000")),
    ("a data 31/02/2027 não existe", lambda a, b: muda(a, "total", "10/01/2027", "31/02/2027")),
    ("fora de ordem", lambda a, b: muda(a, "leituras", "01/11/2026", "02/12/2026")),
    ("fora de ordem", lambda a, b: muda(a, "leituras", "31/12/2026", "30/11/2026")),
    ("período de 14 dias", lambda a, b: muda(a, "leituras", "01/11/2026", "17/11/2026")),
    ("período de 66 dias", lambda a, b: muda(a, "leituras", "01/11/2026", "26/09/2026")),
    ("número de dias", lambda a, b: muda(a, "leituras", "30", "31")),
    ("vencimento é anterior", lambda a, b: muda(a, "total", "10/01/2027", "10/01/2026")),
    ("o mês da conta não combina", lambda a, b: muda(a, "total", "2026", "2025")),
])
def test_recusas(ler, trecho, mexe):
    p1, p2 = conta()
    mexe(p1, p2)
    with pytest.raises(F.FaturaInvalida, match=trecho):
        ler(p1, p2)


@pytest.mark.parametrize("trecho, mexe", [
    ("nome da cidade", lambda a, b: a.pop("cidade")),
    ("datas de leitura", lambda a, b: a.pop("leituras")),
    ("saldo de créditos", lambda a, b: b.pop("saldo")),
    ("saldo de créditos", lambda a, b: muda(b, "saldo", "1.234", ".")),
    ("histórico dos 13 meses", lambda a, b: [b.pop(f"hist{i}") for i in range(13)]),
    ("não traz o mês desta conta", lambda a, b: b.pop("hist0")),
    ("Parte do histórico", lambda a, b: b.pop("hist5")),
    ("Parte do histórico", lambda a, b: muda(b, "hist5", "JUL/26", "JUL/56")),
    ("Parte do histórico", lambda a, b: b.update(outro=[(40, "JUL/26"), (90, "999,00")])),
    ("vencimento está longe", lambda a, b: muda(a, "total", "10/01/2027", "10/04/2027")),
    ("créditos próprios", lambda a, b: a.pop("injetada")),
])
def test_avisos(ler, trecho, mexe):
    p1, p2 = conta()
    mexe(p1, p2)
    f = ler(p1, p2)
    assert len(f["avisos"]) == 1 and trecho in f["avisos"][0]
    assert max(f["historico"], default="") <= "2026-12"


def test_sem_segunda_pagina(ler):
    f = ler(conta()[0])
    assert f["historico"] == {} and f["saldo_kwh"] is None and len(f["avisos"]) == 2


def test_relogio_que_deu_a_volta(ler):
    p1, p2 = conta()
    p1["injetada"] = [(60, "Energia"), (90, "injetada"), (195, "99900"), (225, "150"), (255, "1"), (300, "250")]
    assert ler(p1, p2)["injetado_kwh"] == 250


def test_erro_inesperado_vira_recusa(monkeypatch):
    monkeypatch.setattr(F, "_abrir", lambda conteudo, senha: ([[[{"sem": "texto"}]]], False))
    with pytest.raises(F.FaturaInvalida, match=MUDOU):
        F.ler_pdf(b"")


def com_cobranca_nova():
    p1, p2 = conta()
    p1["parcela"] = item("PARCELAMENTO DEBITO", "55,00")
    muda(p1, "total", "182,34", "237,34")
    return p1, p2


def test_cobranca_desconhecida_nao_vira_energia(ler, banco):
    f = ler(*com_cobranca_nova())
    assert (f["outros_rs"], f["encargos_rs"]) == (55, 0)
    assert len(f["avisos"]) == 1 and "PARCELAMENTO DEBITO (R$ 55,00)" in f["avisos"][0]
    F.salvar(f)
    r = F.resumo()
    assert r["faturas"][0]["outros_rs"] == r["totais"]["outros_rs"] == 55
    # 300 do consumo menos 180 do desconto: a cobrança nova não entra
    assert r["faturas"][0]["energia_rs"] == r["totais"]["energia_rs"] == 120


# ─── Estragos ao acaso ────────────────────────────────────────────────────────

# Campos que aparecem uma vez só na conta, sem outro número para comparar
SEM_CONFERENCIA = {"uc", "cidade", "vencimento", "saldo_kwh", "historico"}
FOLGA = {"tarifa": 0.0002, "compensado_kwh": 0.06, "consumo_kwh": 0.01}   # o resto: 5 centavos


def confere_estrago(ler, certo, paginas, contagem):
    try:
        f = ler(*paginas)
    except F.FaturaInvalida:
        contagem["recusa"] += 1
        return
    if f["avisos"]:
        contagem["aviso"] += 1
        return
    for k in set(certo) - SEM_CONFERENCIA:
        if f[k] != certo[k]:
            assert isinstance(certo[k], float) and abs(f[k] - certo[k]) <= FOLGA.get(k, 0.05) + 1e-9, (k, f[k])
            contagem["dentro da folga"] += 1


@pytest.mark.parametrize("geradora", [True, False])
def test_digito_trocado_nao_passa_calado(ler, geradora):
    certo, contagem = ler(*conta(geradora)), {"recusa": 0, "aviso": 0, "dentro da folga": 0}
    for n, pagina in enumerate(conta(geradora)):
        for linha, itens in pagina.items():
            for i, (x, t) in enumerate(itens):
                for j, letra in enumerate(t):
                    for outra in "0123456789" if letra.isdigit() else ("",):
                        if outra == letra:
                            continue
                        paginas = conta(geradora)
                        paginas[n][linha][i] = (x, t[:j] + outra + t[j + 1:])
                        confere_estrago(ler, certo, paginas, contagem)
    assert contagem["recusa"] > 300 and contagem["aviso"] > 20


@pytest.mark.parametrize("quantas", [1, 2, 3])
def test_linha_que_some_nao_passa_calada(ler, quantas):
    certo, contagem = ler(*conta()), {"recusa": 0, "aviso": 0, "dentro da folga": 0}
    nomes = [(n, l) for n, p in enumerate(conta()) for l in p]
    for i in range(len(nomes)):
        paginas = conta()
        for n, l in nomes[i:i + quantas]:
            del paginas[n][l]
        confere_estrago(ler, certo, paginas, contagem)
    assert contagem["recusa"] and contagem["aviso"] and not contagem["dentro da folga"]


def test_bytes_estragados_so_dao_fatura_invalida():
    sorte = random.Random(7)
    for original in (pdf(*conta()), pdf(*conta(), senha="1")):
        for k in range(200):
            b, i = bytearray(original), sorte.randrange(len(original))
            if k % 4 == 0:
                b = b[:i]
            elif k % 4 == 1:
                del b[i:i + sorte.randrange(1, 400)]
            elif k % 4 == 2:
                for _ in range(sorte.randrange(1, 60)):
                    b[sorte.randrange(len(b))] = sorte.randrange(256)
            else:
                b = bytearray(sorte.randbytes(300)) + b[i:]
            for senha in (None, "1"):
                try:
                    F.ler_pdf(bytes(b), senha)
                except F.FaturaInvalida as e:
                    assert str(e)


# ─── Banco ────────────────────────────────────────────────────────────────────

@pytest.fixture
def banco(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", str(tmp_path / "t.db"))
    db.init_db()
    F.init_schema()
    return str(tmp_path / "t.db")


def grava(uc, ref, consumo=300.0, historico=None, **outros):
    F.salvar({**CERTO, "uc": uc, "referencia": ref, "consumo_kwh": consumo, "historico": historico or {}, **outros})


def meses(ano, inicio, fim):
    return [f"{ano}-{m:02d}" for m in range(inicio, fim + 1)]


def test_banco_vazio(banco):
    r = F.resumo()
    assert r["totais"]["meses"] == [] and r["consumo_medio_mes"] is None and r["injetado_medio_mes"] is None


def test_banco_antigo_ganha_a_coluna_com_varios_ao_mesmo_tempo(tmp_path, monkeypatch):
    caminho = str(tmp_path / "antigo.db")
    monkeypatch.setattr(db, "DB_PATH", caminho)
    db.init_db()
    antigas = [c for c in F.CAMPOS if c != "outros_rs"]
    c = sqlite3.connect(caminho)
    c.execute(f"CREATE TABLE faturas ({', '.join(antigas)}, PRIMARY KEY (uc, referencia))")
    c.execute("CREATE TABLE consumo_historico (uc TEXT NOT NULL, referencia TEXT NOT NULL, kwh REAL NOT NULL, PRIMARY KEY (uc, referencia))")
    for uc, ref in (("1", "2026-11"), ("1", "2026-12"), ("3", "2026-12")):
        linha = {**CERTO, "uc": uc, "referencia": ref}
        c.execute(f"INSERT INTO faturas ({', '.join(antigas)}) VALUES ({', '.join('?' * len(antigas))})", [linha[k] for k in antigas])
        c.executemany("INSERT OR REPLACE INTO consumo_historico VALUES (?, ?, ?)", [(uc, "2025-11", 90), (uc, "2026-05", 80), (uc, ref, 300)])
    c.commit()
    c.close()

    erros = []

    def sobe():
        try:
            F.init_schema()
        except Exception as e:
            erros.append(e)
    fios = [threading.Thread(target=sobe) for _ in range(8)]
    [t.start() for t in fios]
    [t.join() for t in fios]
    assert erros == [] and [f["outros_rs"] for f in F.resumo()["faturas"]] == [0, 0, 0]

    # Conta antiga também leva embora o histórico que só ela cobria: nov/25 está fora dos 13 meses de dez/26
    F.excluir("3", "2026-12")
    F.excluir("1", "2026-11")
    assert [(h["uc"], h["referencia"]) for h in F.resumo()["historico"]] == [
        ("1", "2026-05"), ("1", "2026-11"), ("1", "2026-12")]


def test_excluir_leva_o_historico_e_refaz_com_o_que_sobrou(banco):
    grava("1", "2026-10", 100, {"2026-08": 80, "2026-09": 90, "2026-10": 100})
    antes = F.resumo()
    grava("1", "2026-11", 999, {"2026-07": 1, "2026-09": 2, "2026-10": 3, "2026-11": 999})
    # O consumo da própria conta vale mais que o histórico de outra
    assert {h["referencia"]: h["kwh"] for h in F.resumo()["historico"]} == {
        "2026-07": 1, "2026-08": 80, "2026-09": 2, "2026-10": 100, "2026-11": 999}
    assert F.excluir("1", "2026-11") and F.resumo() == antes
    assert not F.excluir("1", "2026-11")
    assert F.excluir("1", "2026-10") and F.resumo()["historico"] == []


def test_importar_de_novo_substitui(banco):
    f = {**CERTO, "historico": {"2026-11": 50.0}}
    assert F.situacao(f) == {"nova": True, "unidade_nova": True}
    assert F.salvar(f) is True
    assert F.situacao(f) == {"nova": False, "unidade_nova": False}
    assert F.situacao({**f, "referencia": "2027-01"}) == {"nova": True, "unidade_nova": False}
    assert F.salvar({**f, "historico": {}}) is False
    assert [h["referencia"] for h in F.resumo()["historico"]] == ["2026-12"]


def test_terceira_casa_nao_zera_os_totais(banco):
    for ref in meses(2026, 1, 11):
        grava("1", ref)
        grava("2", ref)
    assert F.resumo()["totais"]["meses"] == meses(2026, 1, 11)
    grava("3", "2026-11")
    assert F.resumo()["totais"]["meses"] == meses(2026, 1, 11)
    F.excluir("3", "2026-11")
    # Conta avulsa de um mês antigo: só segura o mês seguinte a ela
    grava("3", "2026-03")
    assert F.resumo()["totais"]["meses"] == [m for m in meses(2026, 1, 11) if m != "2026-04"]


def test_casa_com_conta_atrasada_ainda_e_esperada(banco):
    for ref in meses(2026, 1, 12):
        grava("1", ref, 500)
    for ref in meses(2026, 3, 10):
        if ref != "2026-06":
            grava("2", ref, 400)
    # Jan e fev: a casa 2 não existia. Jun: falta no meio. Nov: 1 mês sem conta. Dez: 2 meses, não é mais esperada.
    assert F.resumo()["totais"]["meses"] == [m for m in meses(2026, 1, 12) if m not in ("2026-06", "2026-11")]


def test_casas_com_contas_de_meses_diferentes(banco):
    grava("1", "2026-10")
    grava("2", "2026-09")
    r = F.resumo()
    # Out: falta a casa 2, que ainda é esperada
    assert r["totais"]["meses"] == ["2026-09"] and r["totais"]["pago_rs"] == 182.34


def test_medias_por_casa(banco):
    for ref in meses(2026, 1, 12):
        grava("1", ref, 500, injetado_kwh=600)
    for ref in meses(2026, 1, 11):
        grava("2", ref, 400, injetado_kwh=None, papel="recebedora")
    r = F.resumo()
    assert (r["consumo_medio_mes"], r["injetado_medio_mes"]) == (900, 600)
    # Casa que parou há tempos não soma no consumo de hoje
    grava("3", "2026-02", 9000)
    assert F.resumo()["consumo_medio_mes"] == 900


# ─── API ──────────────────────────────────────────────────────────────────────

@pytest.fixture
def cliente(banco, monkeypatch):
    from fastapi.testclient import TestClient
    import api
    monkeypatch.setattr(api.usuarios, "da_sessao", lambda token: {"id": 1, "login": "teste", "master": True})
    return TestClient(api.app)


def manda(cliente, arquivo, **campos):
    return cliente.post("/v1/faturas", files={"arquivo": ("conta.pdf", arquivo, "application/pdf")}, data=campos)


def test_api_ler_sem_gravar_e_gravar(cliente):
    r = manda(cliente, pdf(*conta()), salvar="false")
    lida = {k: CERTO[k] for k in ("uc", "cidade", "papel", "referencia", "vencimento", "valor_total", "consumo_kwh",
                                  "compensado_kwh", "injetado_kwh", "saldo_kwh", "avisos")}
    assert r.status_code == 200 and r.json() == {"salva": False, "nova": True, "unidade_nova": True, **lida}
    assert cliente.get("/v1/faturas").json()["faturas"] == []
    assert manda(cliente, pdf(*conta())).json() == {"salva": True, "nova": True, "unidade_nova": True, **lida}
    assert manda(cliente, pdf(*conta()), salvar="true").json() == {"salva": True, "nova": False, "unidade_nova": False, **lida}
    assert cliente.get("/v1/faturas").json()["faturas"][0]["outros_rs"] == 0


def test_api_senha(cliente):
    protegido = pdf(*conta(), senha="12345")
    for campos in ({}, {"senha": ""}, {"senha": "errada"}):
        r = manda(cliente, protegido, **campos)
        assert r.status_code == 423 and "senha" in r.json()["detail"]
    assert manda(cliente, protegido, senha=" 12345 ").json()["salva"] is True


def test_api_recusas(cliente):
    ruim = conta()
    muda(ruim[0], "luz", "12,34", "99,34")
    for arquivo, codigo in ((b"oi", 422), (pdf({}, foto=True), 422), (pdf(*ruim), 422), (b"%PDF" + b"0" * (10 << 20), 413)):
        r = manda(cliente, arquivo)
        assert r.status_code == codigo and r.json()["detail"].startswith("Conta não importada: ")
        assert r.json()["detail"].endswith(".") and ".." not in r.json()["detail"]
    assert cliente.post("/v1/faturas").json()["detail"] == "Nenhum arquivo foi enviado."
    assert cliente.get("/v1/faturas").json()["faturas"] == []


def test_api_excluir(cliente):
    manda(cliente, pdf(*conta()))
    assert cliente.delete("/v1/faturas/1234/2026-12").json() == {"ok": True}
    r = cliente.get("/v1/faturas").json()
    assert r["faturas"] == r["historico"] == r["totais"]["meses"] == []
    assert cliente.delete("/v1/faturas/1234/2026-12").status_code == 404
