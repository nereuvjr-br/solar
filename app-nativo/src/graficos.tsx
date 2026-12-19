// Os dois gráficos do Início, desenhados com SVG: a curva de hoje e as barras dos últimos dias.
import { useState } from "react";
import { Text, View } from "react-native";
import Svg, { G, Line, Path, Rect, Text as T } from "react-native-svg";

import { diaCurto } from "./formato";
import type { DiaGeracao, Leitura } from "./tipos";
import { COR, Vazio } from "./ui";

const ALTURA = 200, ML = 34, MD = 8, MT = 8, MB = 22;

function Quadro({ aoMedir, children, altura = ALTURA }: { aoMedir: (w: number) => void; children: (w: number) => React.ReactNode; altura?: number }) {
  const [w, setW] = useState(0);
  return (
    <View onLayout={(e) => { setW(e.nativeEvent.layout.width); aoMedir(e.nativeEvent.layout.width); }}>
      {w > 0 ? <Svg width={w} height={altura}>{children(w)}</Svg> : <View style={{ height: altura }} />}
    </View>
  );
}

export function GraficoHoje({ dados }: { dados: Leitura[] }) {
  if (dados.length === 0) return <Vazio>A curva aparece quando o sol nascer.</Vazio>;
  const pts = dados.map((r) => ({
    min: Number(r.timestamp.slice(11, 13)) * 60 + Number(r.timestamp.slice(14, 16)),
    kw: r.p_ativa_total / 1000,
  }));
  const topo = Math.max(10, Math.ceil(Math.max(...pts.map((p) => p.kw)) / 2) * 2);
  const X0 = 300, X1 = 1080;
  return (
    <Quadro aoMedir={() => {}}>
      {(w) => {
        const x = (m: number) => ML + ((Math.min(Math.max(m, X0), X1) - X0) / (X1 - X0)) * (w - ML - MD);
        const y = (kw: number) => MT + (1 - kw / topo) * (ALTURA - MT - MB);
        const linha = pts.map((p, i) => `${i ? "L" : "M"}${x(p.min).toFixed(1)},${y(p.kw).toFixed(1)}`).join(" ");
        const area = `${linha} L${x(pts[pts.length - 1].min).toFixed(1)},${y(0)} L${x(pts[0].min).toFixed(1)},${y(0)} Z`;
        return (
          <>
            {[0, topo / 2, topo].map((v) => (
              <G key={v}>
                <Line x1={ML} x2={w - MD} y1={y(v)} y2={y(v)} stroke={COR.borda} strokeWidth={1} />
                <T x={ML - 6} y={y(v) + 4} fill={COR.suave} fontSize={10} textAnchor="end">{`${v}`}</T>
              </G>
            ))}
            {[360, 540, 720, 900, 1080].map((m) => (
              <T key={m} x={x(m)} y={ALTURA - 6} fill={COR.suave} fontSize={10} textAnchor="middle">{`${m / 60}h`}</T>
            ))}
            <Path d={area} fill={COR.verde} fillOpacity={0.2} />
            <Path d={linha} stroke={COR.verde} strokeWidth={2} fill="none" />
          </>
        );
      }}
    </Quadro>
  );
}

export function GraficoDias({ dias, previsto }: { dias: DiaGeracao[]; previsto?: number }) {
  if (dias.length === 0) return <Vazio>Ainda não há dias registrados.</Vazio>;
  const topo = Math.max(20, Math.ceil(Math.max(...dias.map((d) => d.kwh), previsto ?? 0) / 20) * 20);
  return (
    <Quadro aoMedir={() => {}}>
      {(w) => {
        const util = w - ML - MD;
        const passo = util / dias.length;
        const larg = Math.min(passo * 0.7, 22);
        const y = (v: number) => MT + (1 - v / topo) * (ALTURA - MT - MB);
        const cada = Math.ceil(dias.length / 6);
        return (
          <>
            {[0, topo / 2, topo].map((v) => (
              <G key={v}>
                <Line x1={ML} x2={w - MD} y1={y(v)} y2={y(v)} stroke={COR.borda} strokeWidth={1} />
                <T x={ML - 6} y={y(v) + 4} fill={COR.suave} fontSize={10} textAnchor="end">{`${v}`}</T>
              </G>
            ))}
            {dias.map((d, i) => {
              const cx = ML + passo * i + passo / 2;
              return (
                <G key={d.dia}>
                  <Rect x={cx - larg / 2} y={y(d.kwh)} width={larg} height={Math.max(y(0) - y(d.kwh), 1)} rx={3} fill={COR.verde} />
                  {i % cada === 0 ? <T x={cx} y={ALTURA - 6} fill={COR.suave} fontSize={10} textAnchor="middle">{diaCurto(d.dia)}</T> : null}
                </G>
              );
            })}
            {previsto ? <Line x1={ML} x2={w - MD} y1={y(previsto)} y2={y(previsto)} stroke={COR.cinza} strokeWidth={2} strokeDasharray="5 4" /> : null}
          </>
        );
      }}
    </Quadro>
  );
}

// ─── Curva de várias linhas (Histórico e Painel completo) ───────────────────────────────

export interface Serie { chave: keyof Leitura & string; nome: string; cor: string; tracejada?: boolean }

const instante = (ts: string) => Date.parse(ts.replace(" ", "T"));

export function Curva({ pontos, series, unidade, casas = 0, zero, area, altura = ALTURA }: {
  pontos: Leitura[]; series: Serie[]; unidade: string; casas?: number; zero?: boolean; area?: boolean; altura?: number;
}) {
  const ativas = series.filter((s) => pontos.some((p) => typeof p[s.chave] === "number"));
  if (pontos.length < 2 || ativas.length === 0) return <Vazio>Sem leituras neste período.</Vazio>;
  const xs = pontos.map((p) => instante(p.timestamp));
  const x0 = xs[0], x1 = xs[xs.length - 1] || x0 + 1;
  const valores = ativas.flatMap((s) => pontos.map((p) => p[s.chave] as number).filter((v) => typeof v === "number" && Number.isFinite(v)));
  let lo = zero ? 0 : Math.min(...valores), hi = Math.max(...valores);
  if (hi - lo < 1e-9) hi = lo + 1;
  const folga = zero ? 0 : (hi - lo) * 0.08;
  lo -= folga; hi += folga;
  const longo = x1 - x0 > 36 * 3600_000;
  const rotulo = (t: number) => {
    const d = new Date(t);
    const h = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    return longo ? `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}` : h;
  };
  return (
    <View>
      <Quadro aoMedir={() => {}} altura={altura}>
        {(w) => {
          const x = (t: number) => ML + ((t - x0) / (x1 - x0 || 1)) * (w - ML - MD);
          const y = (v: number) => MT + (1 - (v - lo) / (hi - lo)) * (altura - MT - MB);
          return (
            <>
              {[lo, (lo + hi) / 2, hi].map((v, i) => (
                <G key={i}>
                  <Line x1={ML} x2={w - MD} y1={y(v)} y2={y(v)} stroke={COR.borda} strokeWidth={1} />
                  <T x={ML - 6} y={y(v) + 4} fill={COR.suave} fontSize={10} textAnchor="end">{v.toFixed(casas)}</T>
                </G>
              ))}
              {[x0, (x0 + x1) / 2, x1].map((t, i) => (
                <T key={i} x={Math.min(Math.max(x(t), ML + 14), w - MD - 14)} y={altura - 6} fill={COR.suave} fontSize={10} textAnchor="middle">{rotulo(t)}</T>
              ))}
              {ativas.map((s, k) => {
                const seg = pontos.map((p, i) => ({ t: xs[i], v: p[s.chave] as number })).filter((q) => typeof q.v === "number" && Number.isFinite(q.v));
                const d = seg.map((q, i) => `${i ? "L" : "M"}${x(q.t).toFixed(1)},${y(q.v).toFixed(1)}`).join(" ");
                return (
                  <G key={s.chave}>
                    {area && k === 0 ? <Path d={`${d} L${x(seg[seg.length - 1].t).toFixed(1)},${y(lo)} L${x(seg[0].t).toFixed(1)},${y(lo)} Z`} fill={s.cor} fillOpacity={0.18} /> : null}
                    <Path d={d} stroke={s.cor} strokeWidth={2} fill="none" strokeDasharray={s.tracejada ? "5 3" : undefined} />
                  </G>
                );
              })}
            </>
          );
        }}
      </Quadro>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 6 }}>
        {ativas.map((s) => (
          <View key={s.chave} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <View style={{ width: 12, height: 3, backgroundColor: s.cor, borderRadius: 2 }} />
            <Text style={{ color: COR.suave, fontSize: 12 }}>{s.nome} ({unidade})</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
