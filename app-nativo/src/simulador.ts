// As contas do simulador da tela Usina. O aplicativo (app-nativo/src/simulador.ts) e o site (frontend/src/lib/simulador.ts) têm
// este mesmo arquivo, sem nenhuma diferença: mude os dois juntos (um teste do aplicativo confere).
interface Usina {
  placas: number;
  placa_wp: number;
  previsto_mes_kwh: number;
  media_mes_kwh: number | null;
  entradas: { amostras: number; vazia: 1 | 2 | null };
  // Podem faltar numa cópia guardada no telefone antes da versão 2.1.1
  placas_max?: number;
  ganho_ligacao_pct?: number;
}
interface Contas { consumo_medio_mes: number | null; injetado_medio_mes: number | null; economia_por_kwh: number | null }

/** "3.500", "3500,00", "3500.00" e "R$ 3.500": só é centavo o que vem com 1 ou 2 algarismos depois do último separador */
function valorDigitado(texto: string) {
  const [, inteiro, centavos] = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(texto.replace(/[^\d.,-]/g, ""))!;
  return Number(`${inteiro.replace(/[.,]/g, "")}.${centavos ?? 0}`);
}

export function simulador(u: Usina, contas?: Contas | null) {
  /** O que a etiqueta do inversor permite: 13 kW de placas */
  const maximo = Math.max(u.placas_max ?? Math.floor(13_000 / u.placa_wp), u.placas);
  /** As duas entradas já recebem placas: não há ligação para corrigir */
  const separadas = u.entradas.amostras > 0 && !u.entradas.vazia;
  const ganhoPct = separadas ? 0 : u.ganho_ligacao_pct ?? 3;
  /** kWh por mês. Parte do que a usina gera de verdade, e não do previsto no projeto, que ela não alcança */
  const hoje = Math.round(u.media_mes_kwh ?? u.previsto_mes_kwh);
  const gerar = (placas: number, corrigida: boolean) => Math.round(hoje * (placas / u.placas) * (corrigida ? 1 + ganhoPct / 100 : 1));

  // Uso direto = o que a usina gera em média menos o que o relógio mostra indo para a rede
  const temContas = !!contas?.consumo_medio_mes && contas.injetado_medio_mes != null && u.media_mes_kwh != null;
  const necessidade = temContas ? contas!.consumo_medio_mes! + Math.max(u.media_mes_kwh! - contas!.injetado_medio_mes!, 0) : null;
  /** Só vale dinheiro o kWh que tem consumo para abater */
  const aproveitar = (kwh: number) => (necessidade != null ? Math.min(kwh, necessidade) : kwh);

  const folga = maximo - u.placas;
  const cenarios = [
    { nome: "Hoje", kwh: hoje },
    ...(separadas ? [] : [{ nome: "Só corrigir a ligação", kwh: gerar(u.placas, true) }]),
    ...[folga - 2, folga - 1, folga].filter((n) => n > 0).map((n) => ({
      nome: `${separadas ? "Mais" : "Corrigir +"} ${n} ${n === 1 ? "placa" : "placas"}`, kwh: gerar(u.placas + n, true),
    })),
  ];

  return {
    maximo, separadas, ganhoPct, hoje, necessidade, cenarios,
    /** kWh a mais por mês só por corrigir a ligação */
    ganhoLigacao: gerar(u.placas, true) - hoje,
    simular(placas: number, corrigida: boolean, custo: string) {
      const geracao = gerar(placas, corrigida);
      const extra = Math.max(aproveitar(geracao) - aproveitar(hoje), 0);
      const ganhoMes = contas?.economia_por_kwh ? extra * contas.economia_por_kwh : null;
      const investimento = valorDigitado(custo);
      return {
        geracao, ganhoMes,
        saldo: necessidade != null ? geracao - necessidade : null,
        meses: ganhoMes && investimento > 0 ? investimento / ganhoMes : null,
      };
    },
  };
}
