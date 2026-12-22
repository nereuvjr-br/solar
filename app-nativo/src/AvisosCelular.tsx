// Avisos no celular: como e quando este telefone avisa. As escolhas ficam só neste telefone.
import * as Application from "expo-application";
import * as IntentLauncher from "expo-intent-launcher";
import { useCallback, useEffect, useState } from "react";
import { AppState, Linking, View } from "react-native";

import { horaDaCopia } from "./cache";
import { CANAL, canaisDesligados, mostrar, pedirPermissao, podeNotificar } from "./notificar";
import type { Preferencias } from "./regrasAvisos";
import { guardarPreferencias, lerPreferencias, ultimaChecagem, verificarAvisos } from "./tarefa";
import { ROTULO, type Gravidade } from "./textosAvisos";
import { Botao, Cartao, Chave, COR, Mensagem, Tela, Texto, Voltar } from "./ui";

const TIPOS: { g: Gravidade; nome: string; quando: string }[] = [
  { g: "critical", nome: "Graves", quando: "Tocam a sirene: usina parada, defeito, calor demais, falta de comunicação." },
  { g: "warning", nome: "Atenção", quando: "Som normal: energia da rua fora do normal, inversor quente, servidor sem resposta." },
  { g: "info", nome: "Informações", quando: "Sem som: recados que não pedem ação." },
];

/** Abre uma tela de ajustes do Android; se este telefone não a tiver, abre a página do aplicativo. */
async function abrirAjustes(tela: string, canal?: string) {
  try {
    await IntentLauncher.startActivityAsync(`android.settings.${tela}`, { extra: { "android.provider.extra.APP_PACKAGE": Application.applicationId, ...(canal ? { "android.provider.extra.CHANNEL_ID": canal } : null) } });
  } catch {
    await Linking.openSettings().catch(() => {});
  }
}

export function AvisosCelular({ aoVoltar }: { aoVoltar: () => void }) {
  const [permitido, setPermitido] = useState<boolean | null>(null);
  const [desligados, setDesligados] = useState<Gravidade[]>([]);
  const [checagem, setChecagem] = useState({ ultima: 0, tentativa: 0 });
  const [prefs, setPrefs] = useState<Preferencias | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [checando, setChecando] = useState(false);

  const ver = useCallback(async () => {
    setPermitido(await podeNotificar());
    setDesligados(await canaisDesligados());
    setChecagem(await ultimaChecagem());
  }, []);
  useEffect(() => {
    void lerPreferencias().then(setPrefs);
    void ver();
    const t = setInterval(() => void ver(), 15_000);
    const s = AppState.addEventListener("change", (e) => { if (e === "active") void ver(); }); // pode ter mudado nos ajustes do Android
    return () => { clearInterval(t); s.remove(); };
  }, [ver]);

  function mudar(novo: Partial<Preferencias>) {
    if (!prefs) return;
    const p = { ...prefs, ...novo };
    setPrefs(p);
    guardarPreferencias(p).catch(() => setMsg({ ok: false, texto: "Não consegui guardar a escolha. Tente de novo." }));
  }
  async function permitir() {
    await pedirPermissao();
    if (!(await podeNotificar())) await abrirAjustes("APP_NOTIFICATION_SETTINGS"); // já foi negada antes: só nos ajustes
    await ver();
  }
  async function testar(g: Gravidade) {
    const ok = await mostrar({
      chave: `teste-${g}`, severity: g, quieto: false, titulo: `${ROTULO[g]}: aviso de teste`,
      texto: "É assim que este telefone avisa. Não há nada de errado com a usina.", data: {},
    });
    setMsg(!ok ? { ok, texto: "O teste não apareceu: as notificações estão bloqueadas neste telefone." }
      : desligados.includes(g) ? { ok: false, texto: "Este tipo de aviso está desligado nos ajustes do Android. Abra os ajustes dele abaixo." }
      : { ok, texto: g === "info" ? "Teste enviado. Este tipo não faz som: puxe a lista de notificações para ver." : "Teste enviado. Se não ouviu nada, confira o volume e o \"não perturbe\" do telefone." });
  }
  async function checarAgora() {
    setChecando(true);
    await verificarAvisos().then(() => setMsg(null)).catch(() => setMsg({ ok: false, texto: "O servidor não respondeu agora. O telefone tenta de novo sozinho." }));
    await ver();
    setChecando(false);
  }

  return (
    <Tela titulo="Avisos no celular" direita={<Voltar aoVoltar={aoVoltar} />}>
      <Cartao titulo="Este telefone está avisando?">
        {permitido === null ? <Texto suave>Vendo…</Texto> : permitido ? <Texto cor={COR.verde}>Sim. As notificações estão permitidas.</Texto> : (
          <>
            <Mensagem ok={false} texto="Não. O Android está bloqueando as notificações deste aplicativo." />
            <Botao texto="Permitir notificações" aoTocar={() => void permitir()} />
          </>
        )}
        <Texto suave>{checagem.ultima ? `Última vez que perguntou ao servidor: ${horaDaCopia(checagem.ultima)}.` : "Ainda não conseguiu perguntar ao servidor."}</Texto>
        {checagem.tentativa > checagem.ultima ? <Mensagem ok={false} texto={`Tentou ${horaDaCopia(checagem.tentativa)} e não teve resposta.`} /> : null}
        <Texto pequeno cor={COR.apagado}>Com o aplicativo aberto, ele pergunta de minuto em minuto. Fechado, o Android faz isso sozinho a cada 15 minutos ou mais.</Texto>
        <Botao vazio pequeno texto="Perguntar agora" carregando={checando} aoTocar={() => void checarAgora()} />
      </Cartao>

      {msg ? <Mensagem ok={msg.ok} texto={msg.texto} /> : null}

      {prefs ? (
        <>
          <Cartao titulo="O que avisar" nota="Vale só para este telefone. Os avisos continuam todos na tela Avisos.">
            {TIPOS.map(({ g, nome, quando }) => (
              <View key={g} style={{ gap: 6, paddingTop: 8 }}>
                <Chave rotulo={nome} valor={prefs[g]} aoMudar={(v) => mudar({ [g]: v })} />
                <Texto pequeno suave>{quando}</Texto>
                {g === "critical" && !prefs.critical ? <Mensagem ok={false} texto="Desligado: este telefone não vai avisar se a usina parar." /> : null}
                {desligados.includes(g) ? <Mensagem ok={false} texto="Este tipo está desligado nos ajustes do Android." /> : null}
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Botao vazio pequeno texto="Testar" aoTocar={() => void testar(g)} />
                  <Botao vazio pequeno texto="Som e ajustes" aoTocar={() => void abrirAjustes("CHANNEL_NOTIFICATION_SETTINGS", CANAL[g])} />
                </View>
              </View>
            ))}
            <View style={{ gap: 6, paddingTop: 8 }}>
              <Chave rotulo="Resumo do dia" valor={prefs.resumo} aoMudar={(v) => mudar({ resumo: v })} />
              <Texto pequeno suave>Depois do pôr do sol, sem som: quanto a usina gerou e quanto isso vale.</Texto>
            </View>
          </Cartao>

          <Cartao titulo="Horário de silêncio" nota="Neste horário os avisos aparecem sem som. Os graves sempre tocam.">
            <Chave rotulo="Usar horário de silêncio" valor={prefs.silencio} aoMudar={(v) => mudar({ silencio: v })} />
            {prefs.silencio ? (
              <>
                <Hora rotulo="Começa às" valor={prefs.silencioDas} aoMudar={(h) => mudar({ silencioDas: h })} />
                <Hora rotulo="Termina às" valor={prefs.silencioAte} aoMudar={(h) => mudar({ silencioAte: h })} />
                {prefs.silencioDas === prefs.silencioAte ? <Texto pequeno cor={COR.solar}>Com as duas horas iguais, não há silêncio.</Texto> : null}
              </>
            ) : null}
          </Cartao>
        </>
      ) : null}

      <Cartao titulo="Se os avisos demoram a chegar" nota="Para economizar bateria, o Android pode segurar os aplicativos fechados. Na lista, procure Deye Bridge e deixe sem restrição.">
        <Botao vazio texto="Abrir ajustes de bateria" aoTocar={() => void abrirAjustes("IGNORE_BATTERY_OPTIMIZATION_SETTINGS")} />
        <Texto pequeno suave>Para o aviso grave tocar com o "não perturbe" ligado, abra "Som e ajustes" dos Graves e permita ignorar o "não perturbe".</Texto>
      </Cartao>
    </Tela>
  );
}

function Hora({ rotulo, valor, aoMudar }: { rotulo: string; valor: number; aoMudar: (h: number) => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View style={{ flex: 1 }}><Texto>{rotulo}</Texto></View>
      <Botao vazio pequeno texto="−" aoTocar={() => aoMudar((valor + 23) % 24)} />
      <View style={{ minWidth: 48, alignItems: "center" }}><Texto cor="#fff">{String(valor).padStart(2, "0")}:00</Texto></View>
      <Botao vazio pequeno texto="+" aoTocar={() => aoMudar((valor + 1) % 24)} />
    </View>
  );
}
