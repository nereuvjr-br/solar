// O tempo e o sol na usina, para saber se a geração baixa é nuvem. A previsão vem do Open-Meteo, o mesmo serviço gratuito do site;
// ele recebe só a posição arredondada que o servidor informa (GET /sol), nunca o endereço. Sem resposta, o cartão não aparece.
import { Text, View } from "react-native";

import { comTempo } from "./api";
import { useDados } from "./dados";
import { ceu, efeitoDoTempo, lerTempo, num, type Tempo } from "./formato";
import { useSol } from "./sol";
import type { Sol } from "./tipos";
import { COR, Cartao, Texto } from "./ui";

const endereco = (lat: number, lon: number) => `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`
  + "&current=temperature_2m,cloud_cover,weather_code,is_day&hourly=temperature_2m,weather_code&forecast_days=2&timezone=America%2FSao_Paulo";
const GUARDA_MS = 10 * 60_000; // trocar de aba não pergunta de novo
const VALE_MS = 60 * 60_000; // tempo de mais de uma hora atrás não serve para "agora"
let guardado: { url: string; em: number; tempo: Tempo } | null = null;

async function buscarTempo(s: Sol): Promise<{ em: number; tempo: Tempo }> {
  const url = endereco(s.latitude, s.longitude);
  if (guardado?.url === url && Date.now() - guardado.em < GUARDA_MS) return guardado;
  const { r, corpo } = await comTempo(url, 12_000, { credentials: "omit" });
  const tempo = r.ok ? lerTempo(corpo) : null;
  if (!tempo) throw new Error("sem previsão");
  guardado = { url, em: Date.now(), tempo };
  return guardado;
}

export function Clima() {
  const { sol } = useSol();
  return sol && Number.isFinite(sol.latitude) && Number.isFinite(sol.longitude) ? <Cartaz sol={sol} /> : null;
}

function Cartaz({ sol }: { sol: Sol }) {
  const { dados } = useDados(() => buscarTempo(sol), 30 * 60_000, "tempo", false);
  if (!dados || Date.now() - dados.em > VALE_MS) return null;
  const t = dados.tempo, { icone, nome } = ceu(t.codigo, t.dia);
  return (
    <Cartao titulo="Como está o tempo na usina">
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <Text style={{ fontSize: 38 }}>{icone}</Text>
        <View style={{ flex: 1 }}>
          <Text style={{ color: "#fff", fontSize: 17, fontWeight: "700" }}>{num(t.temperatura)} °C, {nome}</Text>
          <Texto suave>{efeitoDoTempo(t)}</Texto>
        </View>
      </View>
      {t.horas.length > 0 ? (
        <View style={{ flexDirection: "row", gap: 6, marginTop: 4 }}>
          {t.horas.map((h) => (
            <View key={h.hora} style={{ flex: 1, alignItems: "center", backgroundColor: COR.fundo, borderRadius: 8, paddingVertical: 6 }}>
              <Text style={{ color: COR.suave, fontSize: 12 }}>{h.hora}</Text>
              <Text style={{ fontSize: 18 }}>{ceu(h.codigo, deDiaAs(h.hora, sol)).icone}</Text>
              <Text style={{ color: COR.texto, fontSize: 12 }}>{num(h.temperatura)}°</Text>
            </View>
          ))}
        </View>
      ) : null}
      <Texto suave>🌅 Nasce às {sol.nascer}   🌇 Se põe às {sol.por}</Texto>
    </Cartao>
  );
}

/** "18h" já é noite na usina? O serviço só diz isso para agora. */
const deDiaAs = (hora: string, sol: Sol) => { const h = hora.replace("h", "").padStart(2, "0") + ":00"; return h >= sol.nascer && h < sol.por; };
