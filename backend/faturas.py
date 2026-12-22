"""
faturas.py — Importação e análise das faturas de energia (Energisa).

O PDF é lido em memória e descartado: só os números de consumo, crédito e
cobrança vão para o banco. Nome, CPF e endereço do titular não são guardados.
"""

import io
import re
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

import pdfplumber
from pdfminer.pdfdocument import PDFPasswordIncorrect

import db

MESES = {
    "janeiro": 1, "fevereiro": 2, "março": 3, "marco": 3, "abril": 4,
    "maio": 5, "junho": 6, "julho": 7, "agosto": 8, "setembro": 9,
    "outubro": 10, "novembro": 11, "dezembro": 12,
}
MESES_ABREV = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN",
               "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"]

# Posições horizontais (pt) das colunas da tabela de itens
X_DESCRICAO, X_UNIDADE, X_QUANT, X_PRECO, X_VALOR, X_PIS = 28, 155, 185, 212, 252, 294

_N = r"(?:\d{1,3}(?:\.\d{3}){1,3}|\d{1,9})"   # parte inteira: "1.234" ou "1234"
_NUM = re.compile(rf"^-?{_N}(?:,\d{{1,8}})?$")
_DATA = re.compile(r"^\d{2}/\d{2}/\d{4}$")

CAMPOS = (
    "uc", "referencia", "papel", "cidade", "leitura_inicio", "leitura_fim",
    "dias", "vencimento", "valor_total", "consumo_kwh", "tarifa",
    "injetado_kwh", "compensado_kwh", "credito_rs", "ajuste_gd_rs", "cip_rs",
    "bandeira_rs", "encargos_rs", "outros_rs", "saldo_kwh",
)


class FaturaInvalida(ValueError):
    """O PDF não pôde ser lido como fatura da Energisa."""


class FaturaProtegida(FaturaInvalida):
    """O PDF só abre com senha, ou a senha informada não serve."""


def _mudou(campo: str) -> FaturaInvalida:
    return FaturaInvalida(f"a conta é da Energisa, mas o desenho da conta mudou e não encontrei {campo}")


# ─── Schema ───────────────────────────────────────────────────────────────────

def init_schema() -> None:
    conn = db.get_connection()
    try:
        # Uma trava só do começo ao fim: três containers sobem ao mesmo tempo
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("""
            CREATE TABLE IF NOT EXISTS faturas (
                uc             TEXT NOT NULL,
                referencia     TEXT NOT NULL,   -- YYYY-MM
                papel          TEXT NOT NULL,   -- geradora | recebedora
                cidade         TEXT NOT NULL,
                leitura_inicio TEXT, leitura_fim TEXT, dias INTEGER,
                vencimento     TEXT,
                valor_total    REAL NOT NULL,
                consumo_kwh    REAL NOT NULL,
                tarifa         REAL,            -- R$/kWh com tributos
                injetado_kwh   REAL,            -- medido no relógio (só geradora)
                compensado_kwh REAL NOT NULL,   -- abatido com créditos
                credito_rs     REAL NOT NULL,   -- valor abatido (positivo)
                ajuste_gd_rs   REAL NOT NULL,   -- taxa dos fios (Lei 14.300)
                cip_rs         REAL NOT NULL,   -- iluminação pública
                bandeira_rs    REAL NOT NULL,
                encargos_rs    REAL NOT NULL,   -- juros e multa
                outros_rs      REAL NOT NULL DEFAULT 0,   -- cobranças que o leitor não conhece
                saldo_kwh      REAL,
                PRIMARY KEY (uc, referencia)
            )
        """)
        if "outros_rs" not in {c["name"] for c in conn.execute("PRAGMA table_info(faturas)")}:
            conn.execute("ALTER TABLE faturas ADD COLUMN outros_rs REAL NOT NULL DEFAULT 0")
        conn.execute("""
            CREATE TABLE IF NOT EXISTS consumo_historico (
                uc TEXT NOT NULL, referencia TEXT NOT NULL, kwh REAL NOT NULL,
                PRIMARY KEY (uc, referencia)
            )
        """)
        # O histórico que cada fatura trouxe; consumo_historico é a junção deles
        conn.execute("""
            CREATE TABLE IF NOT EXISTS fatura_historico (
                uc TEXT NOT NULL, fatura TEXT NOT NULL, referencia TEXT NOT NULL, kwh REAL NOT NULL,
                PRIMARY KEY (uc, fatura, referencia)
            )
        """)
        # Faturas gravadas antes desta tabela existir: cada uma cobre os 13 meses até a sua referência
        conn.execute("""
            INSERT OR IGNORE INTO fatura_historico (uc, fatura, referencia, kwh)
            SELECT f.uc, f.referencia, h.referencia, h.kwh
            FROM faturas f JOIN consumo_historico h ON h.uc = f.uc
             AND h.referencia BETWEEN strftime('%Y-%m', f.referencia || '-01', '-12 months') AND f.referencia
            WHERE NOT EXISTS (SELECT 1 FROM fatura_historico x WHERE x.uc = f.uc AND x.fatura = f.referencia)
        """)
        conn.commit()
    finally:
        conn.close()


# ─── Leitura do PDF ───────────────────────────────────────────────────────────

def _num(texto: str) -> float:
    return float(texto.replace(".", "").replace(",", "."))


def _iso(data: str) -> str:
    try:
        return datetime.strptime(data, "%d/%m/%Y").date().isoformat()
    except ValueError:
        raise FaturaInvalida(f"a data {data} não existe") from None


def _dias(inicio: str, fim: str) -> int:
    return (datetime.fromisoformat(fim) - datetime.fromisoformat(inicio)).days


def _n_mes(ref: str) -> int:
    """Número corrido do mês, para contar a distância entre dois meses."""
    return int(ref[:4]) * 12 + int(ref[5:7])


def _rs(valor: float) -> str:
    return "R$ " + f"{valor:,.2f}".translate(str.maketrans(",.", ".,"))


def _linhas(pagina) -> List[List[dict]]:
    """Agrupa as palavras da página em linhas visuais, da esquerda p/ direita."""
    linhas: List[List[dict]] = []
    for w in sorted(pagina.extract_words(), key=lambda w: w["top"]):
        if linhas and abs(linhas[-1][0]["top"] - w["top"]) < 2:
            linhas[-1].append(w)
        else:
            linhas.append([w])
    return [sorted(l, key=lambda w: w["x0"]) for l in linhas]


def _coluna(linha: List[dict], x_min: float, x_max: float) -> Optional[float]:
    # Alguns PDFs trazem as letras espaçadas ("5 4 0 , 0 0"): junta a coluna toda.
    texto = "".join(w["text"] for w in linha if x_min <= w["x0"] < x_max)
    return _num(texto) if _NUM.match(texto) else None


def _abrir(conteudo: bytes, senha: Optional[str]) -> Tuple[List[List[List[dict]]], bool]:
    """Linhas das duas primeiras páginas e se há imagem nelas."""
    try:
        with pdfplumber.open(io.BytesIO(conteudo), password=senha or None) as pdf:
            paginas = pdf.pages[:2]
            return [_linhas(p) for p in paginas], any(p.images for p in paginas)
    except Exception as e:
        causa = e.args[0] if e.args and isinstance(e.args[0], Exception) else e
        # Uma senha com letras que o PDF não aceita dá ValueError
        if isinstance(causa, PDFPasswordIncorrect) or (senha and isinstance(causa, ValueError)):
            raise FaturaProtegida("a senha não abriu o arquivo; confira e digite de novo" if senha else
                                  "o arquivo está protegido por senha; digite a senha para abrir") from None
        raise FaturaInvalida("o arquivo está danificado ou não é um PDF; baixe a conta de novo") from e


def ler_pdf(conteudo: bytes, senha: Optional[str] = None) -> Dict[str, Any]:
    """Extrai os dados de uma fatura. Lança FaturaInvalida se algo não fechar.

    O que falta sem impedir a leitura vem em `avisos`, em frases prontas para a tela.
    """
    paginas, tem_imagem = _abrir(conteudo, senha)
    try:
        return _extrair(paginas, tem_imagem)
    except FaturaInvalida:
        raise
    except Exception as e:
        raise _mudou("todos os números") from e


def _extrair(paginas: List[List[List[dict]]], tem_imagem: bool) -> Dict[str, Any]:
    textos = [[" ".join(w["text"] for w in l) for l in pag] for pag in paginas]
    tudo = "\n".join(t for pag in textos for t in pag)
    palavras = len(tudo.split())
    if tem_imagem and palavras < 30:
        raise FaturaInvalida("é uma foto; baixe o PDF original no site ou no aplicativo da Energisa")
    if not palavras:
        raise FaturaInvalida("o arquivo está em branco ou danificado; baixe a conta de novo")
    if "ENERGISA" not in tudo.upper():
        raise FaturaInvalida("não parece ser uma conta da Energisa")

    avisos: List[str] = []
    f: Dict[str, Any] = {
        "leitura_inicio": None, "leitura_fim": None, "dias": None,
        "injetado_kwh": None, "saldo_kwh": None, "tarifa": None,
        "consumo_kwh": None, "compensado_kwh": 0.0, "credito_rs": 0.0,
        "ajuste_gd_rs": 0.0, "cip_rs": 0.0, "bandeira_rs": 0.0, "encargos_rs": 0.0,
        "outros_rs": 0.0, "avisos": avisos,
    }

    m = re.search(r"CÓDIGO:\s*0*(\d+)-\d", tudo)
    if not m:
        raise _mudou("o código da unidade consumidora")
    f["uc"] = m.group(1)

    m = re.search(
        rf"([A-Za-zç]+)\s*/\s*(\d{{4}})\s+(\d{{2}}/\d{{2}}/\d{{4}})\s+R\$\s*({_N},\d{{2}})(?!\d)", tudo)
    if not m or m.group(1).lower() not in MESES:
        raise _mudou("o mês da conta ou o valor total")
    f["referencia"] = f"{m.group(2)}-{MESES[m.group(1).lower()]:02d}"
    f["vencimento"] = _iso(m.group(3))
    f["valor_total"] = _num(m.group(4))

    m = re.search(r"^(.+?)\s*\(AG:", tudo, re.M)
    f["cidade"] = m.group(1).strip().title() if m else f"UC {f['uc']}"
    if not m:
        avisos.append("Não encontrei o nome da cidade nesta conta.")

    credito_de_fora = False
    soma = 0.0
    for linha, texto in zip(paginas[0], textos[0]):
        datas = [w["text"] for w in linha if _DATA.match(w["text"])]
        if len(datas) >= 3 and not f["leitura_inicio"]:
            _ler_datas(f, datas, [w["text"] for w in linha])

        if "Energia injetada" in texto:
            numeros = [_num(w["text"]) for w in linha
                       if 190 <= w["x0"] < 325 and _NUM.match(w["text"])]
            if len(numeros) == 4:  # leitura anterior, atual, constante, kWh
                if not _relogio_fecha(*numeros):
                    raise FaturaInvalida("a energia injetada não bate com a leitura do relógio")
                f["injetado_kwh"] = (f["injetado_kwh"] or 0) + numeros[3]
            elif len(numeros) > 1:
                raise _mudou("a energia injetada")

        descricao = "".join(w["text"] for w in linha if X_DESCRICAO - 2 <= w["x0"] < X_UNIDADE)
        if descricao.startswith("Energiaativa") or linha[0]["x0"] > 35:
            continue
        valor = _coluna(linha, X_VALOR, X_PIS)
        if valor is None:
            continue
        quant, preco = _coluna(linha, X_QUANT, X_PRECO), _coluna(linha, X_PRECO, X_VALOR)
        soma += valor

        if descricao.startswith("ConsumoemkWh"):
            if quant is None or preco is None:
                raise _mudou("o consumo e a tarifa")
            if abs(quant * preco - valor) > 0.05:
                raise FaturaInvalida("o consumo vezes a tarifa não dá o valor da energia")
            f["consumo_kwh"] = (f["consumo_kwh"] or 0) + quant
            f["tarifa"] = preco
        elif descricao.startswith("EnergiaAtvInjetada"):
            if quant is None or preco is None:
                raise _mudou("a quantidade de créditos usados")
            if abs(quant * preco + valor) > 0.05:
                raise FaturaInvalida("os créditos usados vezes o preço não dão o desconto da conta")
            f["compensado_kwh"] += quant
            f["credito_rs"] += -valor
            credito_de_fora |= "oUC" in descricao or "mUC" in descricao
        elif descricao.startswith("AjusteGDII"):
            f["ajuste_gd_rs"] += valor
        elif "ILUM" in descricao:
            f["cip_rs"] += valor
        elif descricao.startswith("Adic"):
            f["bandeira_rs"] += valor
        elif descricao.startswith(("JUROS", "MULTA")):
            f["encargos_rs"] += valor
        elif valor:
            f["outros_rs"] += valor
            nome = " ".join(w["text"] for w in linha if w["x0"] < X_UNIDADE)
            avisos.append(f"Cobrança que não conheço: {nome or 'sem nome'} ({_rs(valor)}). Ela entrou em outras cobranças.")

    if f["consumo_kwh"] is None:
        raise _mudou("a linha do consumo")
    if abs(soma - f["valor_total"]) > 0.05:
        raise FaturaInvalida(
            f"a soma dos itens ({_rs(soma)}) difere do total ({_rs(f['valor_total'])})")
    if f["compensado_kwh"] > f["consumo_kwh"] + 0.01:
        raise FaturaInvalida("os créditos usados passam do consumo")
    _conferir_datas(f)

    m = re.search(rf"Saldo Acumulado:\s*({_N}(?:,\d{{1,8}})?)(?!\d|[.,]\d)", tudo)
    if m:
        f["saldo_kwh"] = _num(m.group(1))
    else:
        avisos.append("Não encontrei o saldo de créditos nesta conta.")
    if f["injetado_kwh"] is None and f["compensado_kwh"] and not credito_de_fora:
        avisos.append("A conta usou créditos próprios, mas não encontrei a energia injetada.")
    f["papel"] = "geradora" if f["injetado_kwh"] is not None and not credito_de_fora else "recebedora"
    for k in ("credito_rs", "ajuste_gd_rs", "cip_rs", "bandeira_rs", "encargos_rs", "outros_rs"):
        f[k] = round(f[k], 2)

    f["historico"], incompleto = _ler_historico(paginas[1] if len(paginas) > 1 else [], f["referencia"])
    do_mes = f["historico"].get(f["referencia"])
    if do_mes is not None and abs(do_mes - f["consumo_kwh"]) > 0.01:
        raise FaturaInvalida("o consumo difere do que está no histórico da própria conta")
    if not f["historico"]:
        avisos.append("Não encontrei o histórico dos 13 meses; o consumo foi conferido só pela tarifa.")
    elif do_mes is None:
        avisos.append("O histórico não traz o mês desta conta; o consumo foi conferido só pela tarifa.")
    elif incompleto:
        avisos.append("Parte do histórico de consumo não foi lida.")
    return f


def _ler_datas(f: Dict[str, Any], datas: List[str], palavras: List[str]) -> None:
    """Linha com leitura anterior, leitura atual, número de dias e próxima leitura."""
    inicio, fim, proxima = (_iso(d) for d in datas[:3])
    if not inicio < fim < proxima:
        raise FaturaInvalida("as datas de leitura estão fora de ordem")
    f["leitura_inicio"], f["leitura_fim"], f["dias"] = inicio, fim, _dias(inicio, fim)
    if not 15 <= f["dias"] <= 65:
        raise FaturaInvalida(f"o período de {f['dias']} dias entre as leituras não é possível")
    impresso = [int(p) for p in palavras if re.match(r"^\d{1,3}$", p)]
    if len(impresso) == 1 and impresso[0] != f["dias"]:
        raise FaturaInvalida("o número de dias não bate com as datas de leitura")


def _conferir_datas(f: Dict[str, Any]) -> None:
    if not f["leitura_fim"]:
        f["avisos"].append("Não encontrei as datas de leitura nesta conta.")
    elif abs(_n_mes(f["leitura_fim"]) - _n_mes(f["referencia"])) > 1:
        raise FaturaInvalida("o mês da conta não combina com a data da leitura")
    base = f["leitura_fim"] or f["referencia"] + "-01"
    if f["vencimento"] < base:
        raise FaturaInvalida("o vencimento é anterior à leitura")
    if _dias(base, f["vencimento"]) > 90:
        f["avisos"].append("O vencimento está longe da data da leitura; confira.")


def _relogio_fecha(anterior: float, atual: float, constante: float, kwh: float) -> bool:
    """O kWh da linha é a diferença das leituras vezes a constante (o relógio volta a zero no fim)."""
    voltas = [0] + ([10 ** n for n in range(4, 8)] if atual < anterior else [])
    return kwh >= 0 and any(abs((atual - anterior + v) * constante - kwh) <= 0.5 for v in voltas)


def _ler_historico(linhas: List[List[dict]], referencia: str) -> Tuple[Dict[str, float], bool]:
    """Histórico de 13 meses impresso na segunda página ('DEZ/26  720,00').

    Mês repetido com outro valor, depois da conta ou velho demais fica de fora.
    O segundo retorno diz se ficou algum de fora ou se falta mês no meio.
    """
    achados: Dict[str, set] = {}
    for linha in linhas:
        for a, b in zip(linha, linha[1:]):
            m = re.match(r"^([A-Z]{3})/(\d{2})$", a["text"])
            if m and m.group(1) in MESES_ABREV and re.match(rf"^{_N},\d{{2}}$", b["text"]):
                ref = f"20{m.group(2)}-{MESES_ABREV.index(m.group(1)) + 1:02d}"
                achados.setdefault(ref, set()).add(_num(b["text"]))
    bons = {ref: min(v) for ref, v in achados.items()
            if len(v) == 1 and 0 <= _n_mes(referencia) - _n_mes(ref) <= 12}
    meses = _n_mes(referencia) - _n_mes(min(bons)) + 1 if bons else 0
    return bons, len(bons) < max(len(achados), meses)


# ─── Persistência ─────────────────────────────────────────────────────────────

def situacao(f: Dict[str, Any]) -> Dict[str, bool]:
    """Diz se a fatura e a casa ainda não estão no banco."""
    conn = db.get_connection()
    try:
        refs = {r["referencia"] for r in conn.execute(
            "SELECT referencia FROM faturas WHERE uc = ?", (f["uc"],))}
    finally:
        conn.close()
    return {"nova": f["referencia"] not in refs, "unidade_nova": not refs}


def _refazer_historico(conn, uc: str) -> None:
    """Junta de novo o histórico da casa a partir das faturas que estão no banco."""
    conn.execute("DELETE FROM consumo_historico WHERE uc = ?", (uc,))
    # A fatura mais nova vale mais que as antigas, e o consumo da própria fatura vale mais que todas
    conn.execute("""INSERT OR REPLACE INTO consumo_historico (uc, referencia, kwh)
                    SELECT uc, referencia, kwh FROM fatura_historico WHERE uc = ? ORDER BY fatura""", (uc,))
    conn.execute("""INSERT OR REPLACE INTO consumo_historico (uc, referencia, kwh)
                    SELECT uc, referencia, consumo_kwh FROM faturas WHERE uc = ?""", (uc,))


def salvar(f: Dict[str, Any]) -> bool:
    """Grava a fatura (substitui se já existir). Retorna True se era nova."""
    conn = db.get_connection()
    try:
        nova = conn.execute(
            "SELECT 1 FROM faturas WHERE uc = ? AND referencia = ?",
            (f["uc"], f["referencia"])).fetchone() is None
        conn.execute(
            f"INSERT OR REPLACE INTO faturas ({', '.join(CAMPOS)}) "
            f"VALUES ({', '.join('?' * len(CAMPOS))})",
            [f.get(c) for c in CAMPOS])
        historico = {**f.get("historico", {}), f["referencia"]: f["consumo_kwh"]}
        conn.execute("DELETE FROM fatura_historico WHERE uc = ? AND fatura = ?", (f["uc"], f["referencia"]))
        conn.executemany(
            "INSERT INTO fatura_historico (uc, fatura, referencia, kwh) VALUES (?, ?, ?, ?)",
            [(f["uc"], f["referencia"], ref, kwh) for ref, kwh in historico.items()])
        _refazer_historico(conn, f["uc"])
        conn.commit()
        return nova
    finally:
        conn.close()


def excluir(uc: str, referencia: str) -> bool:
    """Remove a fatura e o histórico que só ela trazia."""
    conn = db.get_connection()
    try:
        cur = conn.execute(
            "DELETE FROM faturas WHERE uc = ? AND referencia = ?", (uc, referencia))
        conn.execute("DELETE FROM fatura_historico WHERE uc = ? AND fatura = ?", (uc, referencia))
        _refazer_historico(conn, uc)
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


# ─── Análise ──────────────────────────────────────────────────────────────────

def _geracao_no_periodo(conn, inicio: str, fim: str) -> Optional[float]:
    """kWh gerados entre duas leituras do relógio, se a telemetria cobrir ambas."""
    def acumulado(dia: str) -> Optional[float]:
        row = conn.execute(
            "SELECT MAX(e_total) FROM telemetria_solar WHERE date(timestamp) = ?", (dia,)
        ).fetchone()
        return row[0] if row and row[0] else None

    a, b = acumulado(inicio), acumulado(fim)
    return round(b - a, 1) if a and b and b > a else None


def resumo() -> Dict[str, Any]:
    """Consolida faturas das casas: balanço mensal, economia e indicadores."""
    conn = db.get_connection()
    try:
        faturas = [dict(r) for r in conn.execute(
            "SELECT * FROM faturas ORDER BY referencia, papel")]
        historico = [dict(r) for r in conn.execute(
            "SELECT * FROM consumo_historico WHERE uc IN (SELECT uc FROM faturas) ORDER BY referencia")]
        for f in faturas:
            f["pago_cheio_kwh"] = max(f["consumo_kwh"] - f["compensado_kwh"], 0)
            f["economia_rs"] = round(f["credito_rs"] - f["ajuste_gd_rs"], 2)
            f["energia_rs"] = round(
                f["valor_total"] - f["ajuste_gd_rs"] - f["cip_rs"] - f["encargos_rs"] - f["outros_rs"], 2)
            f["sobra_kwh"] = f["geracao_kwh"] = f["autoconsumo_kwh"] = None
            f["recebido_kwh"] = None
            if f["papel"] == "geradora" and f["injetado_kwh"] is not None:
                f["sobra_kwh"] = f["injetado_kwh"] - f["compensado_kwh"]
                if f["leitura_inicio"] and f["leitura_fim"]:
                    f["geracao_kwh"] = _geracao_no_periodo(
                        conn, f["leitura_inicio"], f["leitura_fim"])
                if f["geracao_kwh"]:
                    f["autoconsumo_kwh"] = round(f["geracao_kwh"] - f["injetado_kwh"], 1)
    finally:
        conn.close()

    # Crédito novo = variação do saldo + o que foi usado no mês
    por_uc: Dict[str, List[dict]] = {}
    for f in faturas:
        por_uc.setdefault(f["uc"], []).append(f)
    for lista in por_uc.values():
        for ant, atual in zip(lista, lista[1:]):
            if (atual["papel"] == "recebedora" and _mes_seguinte(ant["referencia"]) == atual["referencia"]
                    and None not in (ant["saldo_kwh"], atual["saldo_kwh"])):
                atual["recebido_kwh"] = atual["saldo_kwh"] - ant["saldo_kwh"] + atual["compensado_kwh"]

    unidades = [{"uc": uc, "papel": l[-1]["papel"], "cidade": l[-1]["cidade"]}
                for uc, l in por_uc.items()]
    unidades.sort(key=lambda u: u["papel"])

    # Só entram nos totais os meses com a fatura de todas as casas esperadas. Uma casa é
    # esperada desde a primeira fatura, e deixa de ser quando completa 2 meses sem nenhuma.
    refs = sorted({f["referencia"] for f in faturas})

    def esperadas(ref: str) -> set:
        return {uc for uc, l in por_uc.items() if l[0]["referencia"] <= ref
                and _n_mes(ref) - _n_mes(l[-1]["referencia"]) < 2}

    completos = [r for r in refs
                 if {f["uc"] for f in faturas if f["referencia"] == r} == esperadas(r)]
    base = [f for f in faturas if f["referencia"] in completos]

    def total(campo: str) -> float:
        return round(sum(f[campo] or 0 for f in base), 2)

    def soma_das_medias(valores) -> float:
        """Média de cada casa em uso, somadas: uma conta que falta não puxa o número para baixo."""
        listas = [valores(uc) for uc in sorted(esperadas(refs[-1]))]
        return round(sum(sum(l) / len(l) for l in listas if l), 1)

    compensado = total("compensado_kwh")

    return {
        "unidades": unidades,
        "faturas": faturas,
        "historico": historico,
        "totais": {
            "meses": completos,
            "injetado_kwh": total("injetado_kwh"),
            "consumo_kwh": total("consumo_kwh"),
            "compensado_kwh": compensado,
            "pago_cheio_kwh": total("pago_cheio_kwh"),
            "pago_rs": total("valor_total"),
            "economia_rs": total("economia_rs"),
            "ajuste_gd_rs": total("ajuste_gd_rs"),
            "cip_rs": total("cip_rs"),
            "encargos_rs": total("encargos_rs"),
            "outros_rs": total("outros_rs"),
            "energia_rs": total("energia_rs"),
        },
        "consumo_medio_mes": soma_das_medias(
            lambda uc: [h["kwh"] for h in historico if h["uc"] == uc][-12:]) if refs else None,
        "injetado_medio_mes": soma_das_medias(
            lambda uc: [f["injetado_kwh"] for f in base if f["uc"] == uc and f["injetado_kwh"] is not None])
            if completos else None,
        "saldo_atual_kwh": sum(l[-1]["saldo_kwh"] or 0 for l in por_uc.values()),
        # Quanto cada kWh de crédito poupou de fato, já sem a taxa dos fios
        "economia_por_kwh": round(total("economia_rs") / compensado, 4) if compensado else None,
    }


def _mes_seguinte(ref: str) -> str:
    ano, mes = map(int, ref.split("-"))
    return f"{ano + mes // 12}-{mes % 12 + 1:02d}"
