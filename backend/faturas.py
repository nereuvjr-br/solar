"""
faturas.py — Importação e análise das faturas de energia (Energisa).

O PDF é lido em memória e descartado: só os números de consumo, crédito e
cobrança vão para o banco. Nome, CPF e endereço do titular não são guardados.
"""

import io
import re
from datetime import datetime
from typing import Any, Dict, List, Optional

import pdfplumber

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

_NUM = re.compile(r"^-?[\d.]+(?:,\d+)?$")
_DATA = re.compile(r"^\d{2}/\d{2}/\d{4}$")

CAMPOS = (
    "uc", "referencia", "papel", "cidade", "leitura_inicio", "leitura_fim",
    "dias", "vencimento", "valor_total", "consumo_kwh", "tarifa",
    "injetado_kwh", "compensado_kwh", "credito_rs", "ajuste_gd_rs", "cip_rs",
    "bandeira_rs", "encargos_rs", "saldo_kwh",
)


class FaturaInvalida(ValueError):
    """O PDF não pôde ser lido como fatura da Energisa."""


# ─── Schema ───────────────────────────────────────────────────────────────────

def init_schema() -> None:
    conn = db.get_connection()
    try:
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
                saldo_kwh      REAL,
                PRIMARY KEY (uc, referencia)
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS consumo_historico (
                uc TEXT NOT NULL, referencia TEXT NOT NULL, kwh REAL NOT NULL,
                PRIMARY KEY (uc, referencia)
            )
        """)
        conn.commit()
    finally:
        conn.close()


# ─── Leitura do PDF ───────────────────────────────────────────────────────────

def _num(texto: str) -> float:
    return float(texto.replace(".", "").replace(",", "."))


def _iso(data: str) -> str:
    return datetime.strptime(data, "%d/%m/%Y").date().isoformat()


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


def ler_pdf(conteudo: bytes) -> Dict[str, Any]:
    """Extrai os dados de uma fatura. Lança FaturaInvalida se algo não fechar."""
    try:
        with pdfplumber.open(io.BytesIO(conteudo)) as pdf:
            paginas = [_linhas(p) for p in pdf.pages[:2]]
    except Exception as e:
        raise FaturaInvalida("arquivo não é um PDF legível") from e
    if not paginas:
        raise FaturaInvalida("PDF vazio")

    textos = [[" ".join(w["text"] for w in l) for l in pag] for pag in paginas]
    tudo = "\n".join(t for pag in textos for t in pag)
    if "ENERGISA" not in tudo.upper():
        raise FaturaInvalida("não parece ser uma fatura da Energisa")

    f: Dict[str, Any] = {
        "injetado_kwh": None, "saldo_kwh": None, "tarifa": None,
        "consumo_kwh": None, "compensado_kwh": 0.0, "credito_rs": 0.0,
        "ajuste_gd_rs": 0.0, "cip_rs": 0.0, "bandeira_rs": 0.0, "encargos_rs": 0.0,
    }

    m = re.search(r"CÓDIGO:\s*0*(\d+)-\d", tudo)
    if not m:
        raise FaturaInvalida("código da unidade consumidora não encontrado")
    f["uc"] = m.group(1)

    m = re.search(
        r"([A-Za-zç]+)\s*/\s*(\d{4})\s+(\d{2}/\d{2}/\d{4})\s+R\$\s*([\d.]+,\d{2})", tudo)
    if not m or m.group(1).lower() not in MESES:
        raise FaturaInvalida("mês de referência ou valor total não encontrado")
    f["referencia"] = f"{m.group(2)}-{MESES[m.group(1).lower()]:02d}"
    f["vencimento"] = _iso(m.group(3))
    f["valor_total"] = _num(m.group(4))

    m = re.search(r"^(.+?)\s*\(AG:", tudo, re.M)
    f["cidade"] = m.group(1).strip().title() if m else f"UC {f['uc']}"

    credito_de_fora = False
    soma = 0.0
    for linha, texto in zip(paginas[0], textos[0]):
        datas = [w["text"] for w in linha if _DATA.match(w["text"])]
        if len(datas) >= 3 and "leitura_inicio" not in f:
            f["leitura_inicio"], f["leitura_fim"] = _iso(datas[0]), _iso(datas[1])
            f["dias"] = (datetime.fromisoformat(f["leitura_fim"])
                         - datetime.fromisoformat(f["leitura_inicio"])).days

        if re.search(r"Energia injetada", texto):
            numeros = [_num(w["text"]) for w in linha
                       if 190 <= w["x0"] < 325 and _NUM.match(w["text"])]
            if len(numeros) == 4:  # leitura anterior, atual, constante, kWh
                f["injetado_kwh"] = (f["injetado_kwh"] or 0) + numeros[3]

        descricao = "".join(w["text"] for w in linha if X_DESCRICAO - 2 <= w["x0"] < X_UNIDADE)
        if descricao.startswith("Energiaativa") or linha[0]["x0"] > 35:
            continue
        valor = _coluna(linha, X_VALOR, X_PIS)
        if valor is None:
            continue
        quant = _coluna(linha, X_QUANT, X_PRECO) or 0.0
        soma += valor

        if descricao.startswith("ConsumoemkWh"):
            f["consumo_kwh"] = (f["consumo_kwh"] or 0) + quant
            f["tarifa"] = _coluna(linha, X_PRECO, X_VALOR)
        elif descricao.startswith("EnergiaAtvInjetada"):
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

    if f["consumo_kwh"] is None:
        raise FaturaInvalida("linha de consumo não encontrada")
    if abs(soma - f["valor_total"]) > 0.05:
        raise FaturaInvalida(
            f"soma dos itens (R$ {soma:.2f}) difere do total (R$ {f['valor_total']:.2f})")

    m = re.search(r"Saldo Acumulado:\s*([\d.]+)", tudo)
    if m:
        f["saldo_kwh"] = _num(m.group(1))
    f["papel"] = "geradora" if f["injetado_kwh"] is not None and not credito_de_fora else "recebedora"
    for k in ("credito_rs", "ajuste_gd_rs", "cip_rs", "bandeira_rs", "encargos_rs"):
        f[k] = round(f[k], 2)

    f["historico"] = _ler_historico(paginas[1]) if len(paginas) > 1 else {}
    return f


def _ler_historico(linhas: List[List[dict]]) -> Dict[str, float]:
    """Histórico de 13 meses impresso na segunda página ('DEZ/26  720,00')."""
    historico: Dict[str, float] = {}
    for linha in linhas:
        for a, b in zip(linha, linha[1:]):
            m = re.match(r"^([A-Z]{3})/(\d{2})$", a["text"])
            if m and m.group(1) in MESES_ABREV and re.match(r"^[\d.]+,\d{2}$", b["text"]):
                ref = f"20{m.group(2)}-{MESES_ABREV.index(m.group(1)) + 1:02d}"
                historico[ref] = _num(b["text"])
    return historico


# ─── Persistência ─────────────────────────────────────────────────────────────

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
        conn.executemany(
            "INSERT OR REPLACE INTO consumo_historico (uc, referencia, kwh) VALUES (?, ?, ?)",
            [(f["uc"], ref, kwh) for ref, kwh in historico.items()])
        conn.commit()
        return nova
    finally:
        conn.close()


def excluir(uc: str, referencia: str) -> bool:
    conn = db.get_connection()
    try:
        cur = conn.execute(
            "DELETE FROM faturas WHERE uc = ? AND referencia = ?", (uc, referencia))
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
            "SELECT * FROM consumo_historico ORDER BY referencia")]
        for f in faturas:
            f["pago_cheio_kwh"] = max(f["consumo_kwh"] - f["compensado_kwh"], 0)
            f["economia_rs"] = round(f["credito_rs"] - f["ajuste_gd_rs"], 2)
            f["energia_rs"] = round(
                f["valor_total"] - f["ajuste_gd_rs"] - f["cip_rs"] - f["encargos_rs"], 2)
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

    # Só entram nos totais os meses em que todas as casas têm fatura
    refs = sorted({f["referencia"] for f in faturas})
    completos = [r for r in refs
                 if {f["uc"] for f in faturas if f["referencia"] == r} == set(por_uc)]
    base = [f for f in faturas if f["referencia"] in completos]

    def total(campo: str) -> float:
        return round(sum(f[campo] or 0 for f in base), 2)

    ultimos12 = sorted({h["referencia"] for h in historico})[-12:]
    consumo12 = sum(h["kwh"] for h in historico if h["referencia"] in ultimos12)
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
            "energia_rs": total("energia_rs"),
        },
        "consumo_medio_mes": round(consumo12 / len(ultimos12), 1) if ultimos12 else None,
        "injetado_medio_mes": round(total("injetado_kwh") / len(completos), 1) if completos else None,
        "saldo_atual_kwh": sum(l[-1]["saldo_kwh"] or 0 for l in por_uc.values()),
        # Quanto cada kWh de crédito poupou de fato, já sem a taxa dos fios
        "economia_por_kwh": round(total("economia_rs") / compensado, 4) if compensado else None,
    }


def _mes_seguinte(ref: str) -> str:
    ano, mes = map(int, ref.split("-"))
    return f"{ano + mes // 12}-{mes % 12 + 1:02d}"
