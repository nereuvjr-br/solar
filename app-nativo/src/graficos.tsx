// Os gráficos do aplicativo, desenhados com SVG. Tocar ou arrastar para os lados mostra a hora e o valor; para cima e para baixo a
// tela rola normalmente. No fim, as peças que mostram uma consulta (carregando, erro, dados antigos) e o puxar para atualizar.
import { memo, useMemo, useRef, useState, type ReactNode } from "react";
import { PanResponder, StyleSheet, Text, View, type GestureResponderEvent } from "react-native";
import Svg, { Circle, G, Line, Path, Rect, Text as T } from "react-native-svg";

import { dataBR, diaCurto, diaDaSemana, escala, horaDosMinutos, intervaloMaximo, maisPerto, num, somarDias, trechos } from "./formato";
import type { DiaGeracao, Leitura } from "./tipos";
import { COR, Texto, Vazio } from "./ui";

const ALTURA = 200, ML = 38, MD = 8, MT = 10, MB = 22;
const FALHA_MS = 5 * 60_000; // menos que isto sem leitura não interrompe a linha

/** Cores das casas e das parcelas da conta (as do site, conferidas para daltonismo): a mesma coisa tem sempre a mesma cor. */
export const CORES = { geradora: "#3987e5", recebedora: "#d95926", sobra: "#199e70", outra: "#9085e9", neutro: "#94a3b8" };

// ─── A moldura e o toque ─────────────────────────────────────────────────────

/** O que o toque mostra: os valores em cima do gráfico e a marca dentro dele (faixa = a largura da coluna tocada). */
interface Marca { x: number; faixa?: number; titulo: string; itens: { nome?: string; valor: string; cor: string; y?: number | null }[] }

/** Só pega o gesto quando o dedo anda para os lados. Assim o gráfico não prende a rolagem da tela. */
function useToque(aoTocar: (x: number) => void) {
  const f = useRef(aoTocar);
  f.current = aoTocar;
  return useMemo(() => {
    const inicio = { x: 0, px: 0, py: 0 };
    const mostrar = (e: GestureResponderEvent) => f.current(inicio.x + e.nativeEvent.pageX - inicio.px);
    const pan = PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderGrant: mostrar,
      onPanResponderMove: mostrar,
      onPanResponderTerminationRequest: () => false, // depois que pegou, fica até soltar
    });
    return {
      ...pan.panHandlers,
      onTouchStart: ({ nativeEvent: n }: GestureResponderEvent) => { inicio.x = n.locationX; inicio.px = n.pageX; inicio.py = n.pageY; },
      onTouchEnd: (e: GestureResponderEvent) => { // um toque parado; se a tela rolou, este evento não vem
        if (Math.abs(e.nativeEvent.pageX - inicio.px) < 8 && Math.abs(e.nativeEvent.pageY - inicio.py) < 8) mostrar(e);
      },
    };
  }, []);
}

/** O nome e o valor não se separam no fim da linha */
const inteiro = (t: string) => t.replace(/ /g, "\u00a0");

/**
 * Mede a largura, desenha e cuida do toque. `achar` diz que ponto dos dados está em x; `marcar`, o que mostrar dele.
 * O desenho não é refeito enquanto o dedo anda, só a marca.
 */
function Quadro({ altura = ALTURA, linhas = 1, desenhar, achar, marcar }: {
  altura?: number; linhas?: number; desenhar: (w: number) => ReactNode; achar: (x: number, w: number) => number; marcar: (ponto: number, w: number) => Marca | null;
}) {
  const [w, setW] = useState(0);
  const [ponto, setPonto] = useState<number | null>(null);
  const toque = useToque((x) => { if (w > 0) setPonto(achar(Math.min(Math.max(x, ML), w - MD), w)); });
  const desenho = useMemo(() => (w > 0 ? desenhar(w) : null), [w, desenhar]);
  const m = ponto !== null && w > 0 ? marcar(ponto, w) : null;
  return (
    <View>
      <Text style={{ color: m ? COR.cinza : COR.apagado, fontSize: 12, lineHeight: 17, minHeight: 17 * linhas }}>
        {m ? <Text style={{ color: "#fff", fontWeight: "700" }}>{m.titulo}</Text> : "Toque ou arraste para os lados para ver os valores."}
        {m?.itens.map((i, k) => (
          <Text key={k}>{"   "}<Text style={{ color: i.cor }}>●</Text>{inteiro(i.nome ? ` ${i.nome} ` : " ")}<Text style={{ color: "#fff", fontWeight: "700" }}>{inteiro(i.valor)}</Text></Text>
        ))}
      </Text>
      <View style={{ height: altura }} onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))}>
        {w > 0 ? (
          <Svg width={w} height={altura}>
            {m?.faixa ? <Rect x={m.x - m.faixa / 2} y={MT} width={m.faixa} height={altura - MT - MB} fill="#fff" fillOpacity={0.08} /> : null}
            {desenho}
            {m && !m.faixa ? <Line x1={m.x} x2={m.x} y1={MT} y2={altura - MB} stroke={COR.suave} strokeWidth={1} /> : null}
            {m?.itens.map((i, k) => (i.y != null ? <Circle key={k} cx={m.x} cy={i.y} r={5} fill={i.cor} stroke={COR.cartao} strokeWidth={2} /> : null))}
          </Svg>
        ) : null}
        <View style={StyleSheet.absoluteFill} collapsable={false} {...toque} />
      </View>
    </View>
  );
}

/** As linhas de grade com os números do eixo */
const Grade = ({ w, y, marcas, casas = 0 }: { w: number; y: (v: number) => number; marcas: number[]; casas?: number }) => marcas.map((v) => (
  <G key={v}>
    <Line x1={ML} x2={w - MD} y1={y(v)} y2={y(v)} stroke={COR.borda} strokeWidth={1} />
    <T x={ML - 6} y={y(v) + 4} fill={COR.suave} fontSize={10} textAnchor="end">{num(v, casas)}</T>
  </G>
));
const Embaixo = ({ x, altura = ALTURA, children }: { x: number; altura?: number; children: string }) => (
  <T x={x} y={altura - 6} fill={COR.suave} fontSize={10} textAnchor="middle">{children}</T>
);

/** Uma linha por trecho com leitura. Um ponto sozinho, entre duas faltas, vira um pontinho. */
function caminho(pts: { x: number; y: number }[]): string {
  if (pts.length === 1) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}l0.1,0`;
  return pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join("");
}
/** Uma coluna com a ponta arredondada, apoiada em `base` */
function coluna(x: number, larg: number, base: number, topo: number, redonda = true): string {
  const r = redonda ? Math.min(4, larg / 2, base - topo) : 0;
  return `M${x},${base}V${topo + r}Q${x},${topo} ${x + r},${topo}H${x + larg - r}Q${x + larg},${topo} ${x + larg},${topo + r}V${base}Z`;
}
const Legenda = ({ itens }: { itens: { nome: string; cor: string; linha?: boolean }[] }) => (
  <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 4, marginTop: 6 }}>
    {itens.map((s) => (
      <View key={s.nome} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <View style={{ width: s.linha ? 12 : 10, height: s.linha ? 3 : 10, backgroundColor: s.cor, borderRadius: 2 }} />
        <Text style={{ color: COR.suave, fontSize: 12, flexShrink: 1 }}>{s.nome}</Text>
      </View>
    ))}
  </View>
);

// ─── Início: a curva de hoje e as barras dos últimos dias ────────────────────

export const GraficoHoje = memo(function GraficoHoje({ dados }: { dados: Leitura[] }) {
  const X0 = 300, X1 = 1080; // das 5h às 18h
  const pts = dados.map((r) => ({
    min: Number(r.timestamp.slice(11, 13)) * 60 + Number(r.timestamp.slice(14, 16)) + Number(r.timestamp.slice(17, 19)) / 60,
    kw: (r.p_ativa_total ?? NaN) / 1000,
  })).filter((p) => p.min >= X0 && p.min <= X1 && Number.isFinite(p.kw));
  if (pts.length === 0) return <Vazio>A curva aparece quando o sol nascer.</Vazio>;
  const xs = pts.map((p) => p.min), falha = intervaloMaximo(xs, FALHA_MS / 60_000), partes = trechos(xs, falha);
  const topo = Math.max(10, Math.ceil(Math.max(...pts.map((p) => p.kw)) / 2) * 2);
  const x = (m: number, w: number) => ML + ((m - X0) / (X1 - X0)) * (w - ML - MD);
  const y = (kw: number) => MT + (1 - Math.max(kw, 0) / topo) * (ALTURA - MT - MB);
  return (
    <View>
      <Quadro
        desenhar={(w) => (
          <>
            <Grade w={w} y={y} marcas={[0, topo / 2, topo]} />
            {[360, 540, 720, 900, 1065].map((m) => <Embaixo key={m} x={x(m, w)}>{`${Math.round(m / 60)}h`}</Embaixo>)}
            {partes.map(([a, b]) => {
              const linha = caminho(pts.slice(a, b + 1).map((p) => ({ x: x(p.min, w), y: y(p.kw) })));
              return (
                <G key={a}>
                  {b > a ? <Path d={`${linha}L${x(xs[b], w).toFixed(1)},${y(0)}L${x(xs[a], w).toFixed(1)},${y(0)}Z`} fill={COR.verde} fillOpacity={0.2} /> : null}
                  <Path d={linha} stroke={COR.verde} strokeWidth={2} strokeLinecap="round" fill="none" />
                </G>
              );
            })}
          </>
        )}
        achar={(px, w) => X0 + ((px - ML) / (w - ML - MD)) * (X1 - X0)}
        marcar={(m, w) => {
          const vao = semLeitura(xs, m, falha);
          if (vao) return { x: x(m, w), titulo: `Sem leituras das ${horaDosMinutos(vao[0])} às ${horaDosMinutos(vao[1])}`, itens: [] };
          const p = pts[maisPerto(xs, m)];
          return { x: x(p.min, w), titulo: horaDosMinutos(p.min), itens: [{ nome: "Gerando", valor: `${num(p.kw, 1)} kW`, cor: COR.verde, y: y(p.kw) }] };
        }}
      />
      {xs[0] > 480 ? <Texto pequeno suave>Hoje as medições começaram às {horaDosMinutos(xs[0])}. A geração de antes disso não aparece na curva.</Texto> : null}
    </View>
  );
});

/** Se x caiu no meio de uma falta de leitura, de quando a quando ela foi */
function semLeitura(xs: number[], x: number, falha: number): [number, number] | null {
  const i = xs.findIndex((v) => v > x);
  return i > 0 && xs[i] - xs[i - 1] > falha && xs[i - 1] < x ? [xs[i - 1], xs[i]] : null;
}

export const GraficoDias = memo(function GraficoDias({ dias: medidos, previsto }: { dias: DiaGeracao[]; previsto?: number }) {
  if (medidos.length === 0) return <Vazio>Ainda não há dias registrados.</Vazio>;
  const dias: { dia: string; kwh: number | null }[] = []; // com os dias sem medição, que ficam com o lugar vazio
  for (const m of medidos) {
    while (dias.length && dias.length < 800 && somarDias(dias[dias.length - 1].dia, 1) < m.dia) dias.push({ dia: somarDias(dias[dias.length - 1].dia, 1), kwh: null });
    dias.push(m);
  }
  const topo = Math.max(20, Math.ceil(Math.max(...dias.map((d) => d.kwh ?? 0), previsto ?? 0) / 20) * 20);
  const y = (v: number) => MT + (1 - v / topo) * (ALTURA - MT - MB);
  const passo = (w: number) => (w - ML - MD) / dias.length;
  const cada = Math.ceil(dias.length / 6);
  return (
    <Quadro
      desenhar={(w) => {
        const p = passo(w), larg = Math.min(p * 0.7, 22);
        return (
          <>
            <Grade w={w} y={y} marcas={[0, topo / 2, topo]} />
            {dias.map((d, i) => {
              const cx = ML + p * i + p / 2;
              return (
                <G key={d.dia}>
                  {d.kwh !== null ? <Path d={coluna(cx - larg / 2, larg, y(0), Math.min(y(d.kwh), y(0) - 1))} fill={COR.verde} /> : null}
                  {i % cada === 0 ? <Embaixo x={cx}>{diaCurto(d.dia)}</Embaixo> : null}
                </G>
              );
            })}
            {previsto ? <Line x1={ML} x2={w - MD} y1={y(previsto)} y2={y(previsto)} stroke={COR.cinza} strokeWidth={1.5} strokeDasharray="6 4" /> : null}
          </>
        );
      }}
      achar={(px, w) => Math.min(Math.floor((px - ML) / passo(w)), dias.length - 1)}
      marcar={(i, w) => {
        const d = dias[i];
        if (!d) return null;
        const lugar = { x: ML + passo(w) * (i + 0.5), faixa: Math.max(passo(w), 3) };
        if (d.kwh === null) return { ...lugar, titulo: `Sem leituras em ${dataBR(d.dia)}`, itens: [] };
        const pct = previsto ? ` (${num((d.kwh / previsto) * 100)}% do esperado)` : "";
        return { ...lugar, titulo: `${dataBR(d.dia)}, ${diaDaSemana(d.dia)}`, itens: [{ valor: `${num(d.kwh, 1)} kWh${pct}`, cor: COR.verde }] };
      }}
      linhas={2}
    />
  );
});

// ─── Curva de várias linhas (Histórico e Painel completo) ────────────────────

export interface Serie { chave: keyof Leitura & string; nome: string; cor: string; tracejada?: boolean }

const instante = (ts: string) => Date.parse(ts.replace(" ", "T"));
const doisDigitos = (n: number) => String(n).padStart(2, "0");

/** `limite` desenha a linha tracejada com o nome e o número dela. Onde faltou leitura a linha é interrompida. */
export function Curva({ pontos, series, unidade, casas = 0, zero, area, altura = ALTURA, limite }: {
  pontos: Leitura[]; series: Serie[]; unidade: string; casas?: number; zero?: boolean; area?: boolean; altura?: number; limite?: { valor: number; texto: string };
}) {
  const valor = (p: Leitura, s: Serie) => { const v = p[s.chave]; return typeof v === "number" && Number.isFinite(v) ? v : null; };
  const ativas = series.filter((s) => pontos.some((p) => valor(p, s) !== null));
  if (pontos.length < 2 || ativas.length === 0) return <Vazio>Sem leituras neste período.</Vazio>;
  const xs = pontos.map((p) => instante(p.timestamp));
  const x0 = xs[0], x1 = Math.max(xs[xs.length - 1], x0 + 1);
  const falha = intervaloMaximo(xs, FALHA_MS);
  const valores = ativas.flatMap((s) => pontos.map((p) => valor(p, s)).filter((v) => v !== null));
  const eixo = escala(Math.min(...valores, zero ? 0 : Infinity), Math.max(...valores, limite ? limite.valor * 1.05 : -Infinity));
  const longo = x1 - x0 > 36 * 3600_000;
  const hora = (t: number) => { const d = new Date(t); return `${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`; };
  const dia = (t: number) => { const d = new Date(t); return `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}`; };
  const quando = (t: number) => (longo ? `${dia(t)} às ${hora(t)}` : hora(t));
  const x = (t: number, w: number) => ML + ((t - x0) / (x1 - x0)) * (w - ML - MD);
  const y = (v: number) => MT + (1 - (v - eixo.lo) / (eixo.hi - eixo.lo)) * (altura - MT - MB);
  return (
    <View>
      <Quadro
        altura={altura}
        linhas={Math.ceil((ativas.length + 1) / 2)}
        desenhar={(w) => (
          <>
            <Grade w={w} y={y} marcas={eixo.marcas} casas={eixo.casas} />
            {[x0, (x0 + x1) / 2, x1].map((t, i) => <Embaixo key={i} altura={altura} x={Math.min(Math.max(x(t, w), ML + 14), w - MD - 14)}>{longo ? dia(t) : hora(t)}</Embaixo>)}
            {limite ? (
              <G>
                <Line x1={ML} x2={w - MD} y1={y(limite.valor)} y2={y(limite.valor)} stroke={COR.cinza} strokeWidth={1.5} strokeDasharray="6 4" />
                <T x={w - MD} y={y(limite.valor) - 5} fill={COR.cinza} fontSize={10} textAnchor="end">{`${limite.texto}: ${num(limite.valor)} ${unidade}`}</T>
              </G>
            ) : null}
            {ativas.map((s, k) => {
              const lidos = pontos.flatMap((p, i) => { const v = valor(p, s); return v === null ? [] : [{ t: xs[i], v }]; }); // uma medida pode faltar sozinha
              return trechos(lidos.map((p) => p.t), falha).map(([a, b]) => {
                const seg = lidos.slice(a, b + 1).map((p) => ({ x: x(p.t, w), y: y(p.v) })), d = caminho(seg);
                return (
                  <G key={`${s.chave}${a}`}>
                    {area && k === 0 && b > a ? <Path d={`${d}L${seg[seg.length - 1].x.toFixed(1)},${y(eixo.lo)}L${seg[0].x.toFixed(1)},${y(eixo.lo)}Z`} fill={s.cor} fillOpacity={0.18} /> : null}
                    <Path d={d} stroke={s.cor} strokeWidth={2} strokeLinecap="round" fill="none" strokeDasharray={s.tracejada ? "5 4" : undefined} />
                  </G>
                );
              });
            })}
          </>
        )}
        achar={(px, w) => x0 + ((px - ML) / (w - ML - MD)) * (x1 - x0)}
        marcar={(t, w) => {
          if (t < x0 || t > x1) return null; // o dia mudou depois do toque
          const vao = semLeitura(xs, t, falha);
          if (vao) return { x: x(t, w), titulo: longo ? `Sem leituras de ${quando(vao[0])} até ${quando(vao[1])}` : `Sem leituras das ${hora(vao[0])} às ${hora(vao[1])}`, itens: [] };
          const i = maisPerto(xs, t);
          return {
            x: x(xs[i], w), titulo: quando(xs[i]),
            itens: ativas.map((s) => { const v = valor(pontos[i], s); return { nome: s.nome, valor: v === null ? "–" : `${num(v, casas)} ${unidade}`, cor: s.cor, y: v === null ? null : y(v) }; }),
          };
        }}
      />
      <Legenda itens={ativas.map((s) => ({ nome: `${s.nome} (${unidade})`, cor: s.cor, linha: true }))} />
    </View>
  );
}

// ─── Meses lado a lado: colunas (sozinhas ou empilhadas) e linhas ────────────

export interface SerieMes {
  nome: string; cor: string;
  /** um valor por mês; null = não há */
  valores: (number | null | undefined)[];
  /** colunas com o mesmo nome aqui ficam uma em cima da outra */
  pilha?: string;
  /** em vez de coluna, uma linha com pontos */
  linha?: boolean; tracejada?: boolean;
}

/** `meses` são os nomes embaixo ("Dez/26"). `teto` iguala o eixo de gráficos que se comparam. */
export function GraficoMeses({ meses, series, texto, teto, altura = ALTURA }: { meses: string[]; series: SerieMes[]; texto: (v: number) => string; teto?: number; altura?: number }) {
  const n = meses.length;
  if (n === 0 || !series.some((s) => s.valores.some((v) => v != null))) return <Vazio>Ainda não há dados para este gráfico.</Vazio>;
  const barras = series.filter((s) => !s.linha), linhas = series.filter((s) => s.linha);
  const pilhas = [...new Set(barras.map((s) => s.pilha ?? s.nome))].map((p) => barras.filter((s) => (s.pilha ?? s.nome) === p));
  const altos = [...pilhas.flatMap((p) => meses.map((_, i) => p.reduce((t, s) => t + Math.max(s.valores[i] ?? 0, 0), 0))), ...linhas.flatMap((s) => s.valores.map((v) => v ?? 0))];
  const eixo = escala(Math.min(0, ...linhas.flatMap((s) => s.valores.map((v) => v ?? 0))), teto ?? Math.max(...altos));
  const y = (v: number) => MT + (1 - (v - eixo.lo) / (eixo.hi - eixo.lo)) * (altura - MT - MB);
  const passo = (w: number) => (w - ML - MD) / n;
  const meio = (i: number, w: number) => ML + passo(w) * (i + 0.5);
  return (
    <View>
      <Quadro
        altura={altura}
        linhas={Math.ceil((series.length + 1) / 2)}
        desenhar={(w) => {
          const p = passo(w), cada = Math.ceil(n / Math.max(Math.floor((w - ML - MD) / 40), 1));
          const larg = Math.max(Math.min(24, (p * 0.8 - 2 * (pilhas.length - 1)) / Math.max(pilhas.length, 1)), 1);
          const inicio = (larg * pilhas.length + 2 * (pilhas.length - 1)) / 2;
          return (
            <>
              <Grade w={w} y={y} marcas={eixo.marcas} casas={eixo.casas} />
              {meses.map((m, i) => ((n - 1 - i) % cada === 0 ? <Embaixo key={m} altura={altura} x={Math.min(meio(i, w), w - 16)}>{m}</Embaixo> : null))}
              {pilhas.map((pilha, k) => meses.map((m, i) => {
                let soma = 0;
                const cheias = pilha.filter((s) => (s.valores[i] ?? 0) > 0);
                return cheias.map((s, j) => {
                  const base = y(soma) - (j ? 2 : 0); // um respiro entre as partes empilhadas
                  soma += s.valores[i]!;
                  return base - y(soma) > 0.5 ? <Path key={`${k}${m}${s.nome}`} d={coluna(meio(i, w) - inicio + k * (larg + 2), larg, base, y(soma), j === cheias.length - 1)} fill={s.cor} /> : null;
                });
              }))}
              {linhas.map((s) => {
                const xs = meses.flatMap((_, i) => (s.valores[i] != null ? [i] : []));
                return (
                  <G key={s.nome}>
                    {trechos(xs, 1).map(([a, b]) => (b > a ? <Path key={a} d={caminho(xs.slice(a, b + 1).map((i) => ({ x: meio(i, w), y: y(s.valores[i]!) })))} stroke={s.cor} strokeWidth={2} fill="none" strokeDasharray={s.tracejada ? "5 4" : undefined} /> : null))}
                    {xs.map((i) => <Circle key={i} cx={meio(i, w)} cy={y(s.valores[i]!)} r={4.5} fill={s.cor} stroke={COR.cartao} strokeWidth={1.5} />)}
                  </G>
                );
              })}
            </>
          );
        }}
        achar={(px, w) => Math.min(Math.floor((px - ML) / passo(w)), n - 1)}
        marcar={(i, w) => (i < n ? {
          x: meio(i, w), faixa: passo(w), titulo: meses[i],
          itens: series.map((s) => ({ nome: s.nome, valor: s.valores[i] == null ? "–" : texto(s.valores[i]!), cor: s.cor })),
        } : null)}
      />
      {series.length > 1 ? <Legenda itens={series} /> : null}
    </View>
  );
}

// ─── Consultas na tela ───────────────────────────────────────────────────────

/** O que useDados devolve, na parte que interessa para mostrar */
export interface Busca<T> { dados: T | null; erro: string | null; quando: string | null }

/** Embaixo de um número: por que ele ainda não apareceu, ou de quando ele é se a última busca falhou. */
export const Idade = ({ q }: { q: Busca<unknown> }) => q.dados === null ? <Texto pequeno suave>{q.erro ?? "Carregando…"}</Texto>
  : q.quando ? <Texto pequeno cor={COR.solar}>Dados de {q.quando}. Não deu para atualizar.</Texto> : null;

/** Mostra a consulta: carregando ou o erro enquanto não há dados; `vazio` quando ele devolve uma frase; senão, os dados. */
export function Consulta<T>({ q, vazio, children }: { q: Busca<T>; vazio?: (d: T) => string | null; children: (d: T) => ReactNode }) {
  if (q.dados === null) return <Vazio>{q.erro ?? "Carregando…"}</Vazio>;
  const nada = vazio?.(q.dados);
  return <><Idade q={q} />{nada ? <Vazio>{nada}</Vazio> : children(q.dados)}</>;
}

/** Puxar para baixo: refaz todas as buscas da tela, e a rodinha some quando a última termina. Use <Tela {...puxar}>. */
export function usePuxar(...buscas: (() => Promise<unknown>)[]) {
  const [atualizando, setAtualizando] = useState(false);
  return { atualizando, aoAtualizar: () => { setAtualizando(true); void Promise.allSettled(buscas.map((b) => b())).then(() => setAtualizando(false)); } };
}
