// Contas de luz: o que veio, quanto viria sem o solar e o saldo de créditos de cada unidade.
import { Text, View } from "react-native";

import { api } from "./api";
import { useDados } from "./dados";
import { mesCurto, num, reais } from "./formato";
import { COR, Barra, Cartao, Tela, Texto, Vazio } from "./ui";

export function Contas() {
  const { dados: f, erro, carregando, recarregar } = useDados(api.faturas, 600_000);
  const tela = (c: React.ReactNode) => <Tela titulo="Contas de luz" aoAtualizar={() => void recarregar()} atualizando={carregando}>{c}</Tela>;
  if (!f) return tela(<Vazio>{erro ?? "Carregando…"}</Vazio>);
  if (f.faturas.length === 0) return tela(<Vazio>Nenhuma conta importada ainda. Importe os PDFs das contas no painel pelo navegador.</Vazio>);
  const t = f.totais;
  return tela(
    <>
      <Cartao titulo="Resumo" nota={`De ${mesCurto(t.meses[0])} a ${mesCurto(t.meses.at(-1)!)}`}>
        <Linha rotulo="Você economizou" valor={reais(t.economia_rs)} cor={COR.verde} />
        <Linha rotulo="Você pagou" valor={reais(t.pago_rs)} />
        <Linha rotulo="Energia injetada na rede" valor={`${num(t.injetado_kwh)} kWh`} />
        <Linha rotulo="Energia consumida" valor={`${num(t.consumo_kwh)} kWh`} />
        <Linha rotulo="Créditos que sobraram" valor={`${num(f.saldo_atual_kwh)} kWh`} />
      </Cartao>
      {f.unidades.map((u) => {
        const doMes = f.faturas.filter((x) => x.uc === u.uc).reverse();
        return (
          <Cartao key={u.uc} titulo={`${u.cidade} · ${u.papel === "geradora" ? "geradora" : "recebedora"}`} nota={`Unidade ${u.uc}`}>
            {doMes.map((c) => {
              const sem = c.valor_total + c.economia_rs;
              return (
                <View key={c.referencia} style={{ gap: 4, paddingVertical: 8, borderTopColor: COR.borda, borderTopWidth: 1 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
                    <Text style={{ color: COR.texto, fontSize: 14, fontWeight: "600" }}>{mesCurto(c.referencia)}</Text>
                    <Text style={{ color: "#fff", fontSize: 18, fontWeight: "700" }}>{reais(c.valor_total)}</Text>
                  </View>
                  <Barra pct={sem > 0 ? (c.valor_total / sem) * 100 : null} cor={COR.cinza} />
                  <Texto pequeno suave>Sem o solar viria perto de {reais(sem)}. <Text style={{ color: COR.verde }}>Economia de {reais(c.economia_rs)}.</Text></Texto>
                  <Texto pequeno suave>Consumo {num(c.consumo_kwh)} kWh · compensado {num(c.compensado_kwh)} kWh{c.saldo_kwh != null ? ` · saldo ${num(c.saldo_kwh)} kWh` : ""}</Texto>
                  {c.pago_cheio_kwh > 0 ? <Texto pequeno cor={COR.solar}>Os créditos não cobriram tudo: {num(c.pago_cheio_kwh)} kWh pagos a preço cheio.</Texto> : null}
                </View>
              );
            })}
          </Cartao>
        );
      })}
    </>,
  );
}

const Linha = ({ rotulo, valor, cor }: { rotulo: string; valor: string; cor?: string }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 }}>
    <Texto suave>{rotulo}</Texto>
    <Text style={{ color: cor ?? COR.texto, fontSize: 14, fontWeight: "700" }}>{valor}</Text>
  </View>
);
