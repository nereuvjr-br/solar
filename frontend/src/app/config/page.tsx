// src/app/config/page.tsx — Configuração em tabs
"use client";

import { useState, useEffect, useTransition } from "react";
import { api } from "@/lib/api";
import type { SystemConfig } from "@/types/telemetry";
import { Input, Toggle } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  Save, RotateCcw, Wifi, Database,
  Radio, Server, ShieldCheck, AlertTriangle, ChevronDown, ChevronRight,
  MapPin, Key, Clock, Calendar, Bell, Send, Settings, Zap,
} from "lucide-react";

type TabId = "conexao" | "coleta" | "notificacoes" | "sistema" | "seguranca" | "avancado";

const TABS: { id: TabId; label: string; icon: React.ReactNode; description: string }[] = [
  { id: "conexao",      label: "Conexão",       icon: <Radio size={14} />,      description: "Inversor e Datalogger" },
  { id: "coleta",       label: "Coleta & Nuvem", icon: <Zap size={14} />,        description: "Intervalos e WebSocket" },
  { id: "notificacoes", label: "Notificações",   icon: <Bell size={14} />,       description: "Alertas por Telegram" },
  { id: "sistema",      label: "Sistema",        icon: <Settings size={14} />,   description: "Local e banco de dados" },
  { id: "seguranca",    label: "Segurança",      icon: <ShieldCheck size={14} />, description: "Usuário, senha e JWT" },
  { id: "avancado",     label: "Avançado",       icon: <Database size={14} />,   description: "API e Modbus" },
];

const DEFAULT_CONFIG: SystemConfig = {
  inverter_ip:       "192.168.1.100",
  inverter_port:     8899,
  logger_sn:         2918759510,
  mb_slave_id:       1,
  intervalo_normal:  2,
  intervalo_noturno: 300,
  ws_enabled:        true,
  ws_server_url:     "ws://seu-servidor.com:8765/ws/device",
  ws_secret_token:   "",
  api_host:          "0.0.0.0",
  api_port:          8000,
  // Banco de dados
  db_path:           "solar.db",
  // Sistema
  system_start_date: "2025-07-17",
  // Telegram
  telegram_enabled:    false,
  telegram_bot_token:  "",
  telegram_chat_id:    "",
  telegram_cooldown_s: 1800,
  // Localização
  latitude:          -7.1932314,
  longitude:         -35.8829929,
  // Segurança
  admin_user:        "admin",
  admin_password:    "",
  jwt_secret_key:    "",
  jwt_algorithm:     "HS256",
  access_token_expire_minutes: 43200,
  // Blocos Modbus
  bloco_a_start:     58,
  bloco_a_count:     33,
  bloco_b_start:     109,
  bloco_b_count:     4,
  bloco_c_start:     596,
  bloco_c_count:     20,
  // Registradores
  reg_status:        59,
  reg_temp:          90,
  reg_e_dia:         60,
  reg_e_total:       63,
  reg_v_pv1:         109,
  reg_i_pv1:         110,
  reg_v_pv2:         111,
  reg_i_pv2:         112,
  reg_v_l1:          73,
  reg_v_l2:          0,
  reg_v_l3:          0,
  reg_i_l1:          76,
  reg_i_l2:          0,
  reg_i_l3:          0,
  reg_f_grid:        79,
  reg_p_total:       84,
  reg_pf:            0,
};

export default function ConfigPage() {
  const [activeTab, setActiveTab] = useState<TabId>("conexao");
  const [cfg, setCfg]         = useState<SystemConfig>(DEFAULT_CONFIG);
  const [saved, setSaved]     = useState(false);
  const [error, setError]     = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [isPending, startTx]  = useTransition();
  const [isTesting, setIsTesting] = useState(false);
  const [isTestingWS, setIsTestingWS] = useState(false);
  const [isTestingAPI, setIsTestingAPI] = useState(false);
  const [isTestingTelegram, setIsTestingTelegram] = useState(false);
  const [telegramTestResult, setTelegramTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [showJwt, setShowJwt]     = useState(false);
  const [currentOrigin, setCurrentOrigin] = useState("");
  const [showModbus, setShowModbus] = useState(false);

  // Carrega configuração atual do backend
  useEffect(() => {
    // Detecta o IP/Host atual do navegador para facilitar as instruções
    setCurrentOrigin(window.location.hostname);

    api.config()
      .then(setCfg)
      .catch(() => { /* usa defaults se backend não tiver endpoint de config */ });
  }, []);

  function set<K extends keyof SystemConfig>(key: K, value: SystemConfig[K]) {
    setCfg((prev) => ({ ...prev, [key]: value }));
    setSaved(false);
  }

  const handleSave = () => {
    startTx(async () => {
      setError(null);
      setSaved(false);
      try {
        await api.saveConfig(cfg);
        setSaved(true);
        setTimeout(() => setSaved(false), 3000);
      } catch (e) {
        setError(String(e));
      }
    });
  };

  const handleReset = () => {
    setCfg(DEFAULT_CONFIG);
    setSaved(false);
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await api.testConnection(cfg);
      setTestResult({ ...res, message: `Inversor: ${res.message}` });
    } catch (e) {
      setError("Falha ao comunicar com inversor: " + String(e));
    } finally {
      setIsTesting(false);
    }
  };

  const handleTestWS = async () => {
    setIsTestingWS(true);
    setTestResult(null);
    try {
      const res = await api.testWS(cfg);
      setTestResult({ ...res, message: `WebSocket: ${res.message}` });
    } catch (e) {
      setError("Falha ao comunicar com WebSocket via API: " + String(e));
    } finally {
      setIsTestingWS(false);
    }
  };

  const handleTestAPI = async () => {
    setIsTestingAPI(true);
    setTestResult(null);
    try {
      const res = await api.ping();
      setTestResult({ success: true, message: `API Local Online! Hora servidor: ${new Date(res.server_time).toLocaleString()}` });
    } catch (e) {
      setTestResult({ success: false, message: "API Local Offline ou inacessível: " + String(e) });
    } finally {
      setIsTestingAPI(false);
    }
  };

  const displayHost = cfg.api_host === "0.0.0.0" ? currentOrigin : cfg.api_host;
  const apiBaseUrl = `http://${displayHost}:${cfg.api_port}/v1`;

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-4">

      {/* ─── Header ──────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white">Configuração</h1>
          <p className="text-sm text-gray-400 mt-0.5">Parâmetros do inversor, coleta, notificações e segurança</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" icon={<RotateCcw size={13} />} onClick={handleReset}>
            Resetar
          </Button>
          <Button size="sm" icon={<Save size={13} />} onClick={handleSave} loading={isPending}>
            Salvar
          </Button>
        </div>
      </div>

      {/* ─── Feedback global ─────────────────────────────────────────────── */}
      {saved && (
        <div className="bg-green-950 border border-green-800 text-green-300 rounded-lg px-4 py-3 text-sm flex items-center gap-2">
          <ShieldCheck size={15} /> Configurações salvas com sucesso.
        </div>
      )}
      {testResult && (
        <div className={`border rounded-lg px-4 py-3 text-sm flex items-center gap-2 ${testResult.success ? "bg-green-950 border-green-800 text-green-300" : "bg-red-950 border-red-800 text-red-300"}`}>
          {testResult.success ? <ShieldCheck size={15} /> : <AlertTriangle size={15} />}
          {testResult.message}
        </div>
      )}
      {error && (
        <div className="bg-red-950 border border-red-800 text-red-300 rounded-lg px-4 py-3 text-sm flex items-center gap-2">
          <AlertTriangle size={15} /> {error}
        </div>
      )}

      {/* ─── Tab Bar ─────────────────────────────────────────────────────── */}
      <div className="border-b border-gray-800 overflow-x-auto">
        <div className="flex gap-1 min-w-max">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => { setActiveTab(tab.id); setTestResult(null); setError(null); }}
              className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-t-lg transition-colors border-b-2 -mb-px whitespace-nowrap ${
                activeTab === tab.id
                  ? "border-solar-400 text-solar-400 bg-solar-400/5"
                  : "border-transparent text-gray-400 hover:text-gray-200 hover:bg-white/5"
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* ─── Tab description ─────────────────────────────────────────────── */}
      {(() => {
        const t = TABS.find((t) => t.id === activeTab);
        return t ? (
          <p className="text-xs text-gray-500">{t.description}</p>
        ) : null;
      })()}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB: Conexão                                                       */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === "conexao" && (
        <div className="space-y-5">
          <SectionCard title="Inversor & Datalogger" icon={<Radio size={16} />}>
            <p className="text-xs text-slate-500 mb-4">
              Configure o endereço de rede do <strong className="text-slate-300">Datalogger LSW-3</strong> que acompanha
              o inversor Deye. Ele atua como ponte entre o barramento Modbus do inversor e a sua rede local via TCP.
              Recomenda-se reservar um IP fixo no roteador (DHCP reservation) para evitar reconexões desnecessárias.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="IP do Datalogger (LSW-3)"
                value={cfg.inverter_ip}
                onChange={(e) => set("inverter_ip", e.target.value)}
                placeholder="192.168.1.100"
                hint="IP fixo ou DHCP reservado na sua rede local"
              />
              <Input
                label="Porta Modbus TCP"
                type="number"
                value={cfg.inverter_port}
                onChange={(e) => set("inverter_port", Number(e.target.value))}
                hint="Padrão Solarman: 8899"
              />
              <Input
                label="Número de Série do Logger (S/N)"
                type="number"
                value={cfg.logger_sn}
                onChange={(e) => set("logger_sn", Number(e.target.value))}
                hint="Impresso na etiqueta do datalogger (ex: 2918759510)"
                className="sm:col-span-2"
              />
              <Input
                label="Modbus Slave ID"
                type="number"
                min={1}
                max={247}
                value={cfg.mb_slave_id}
                onChange={(e) => set("mb_slave_id", Number(e.target.value))}
                hint="Endereço Modbus do inversor — padrão Deye: 1"
              />
            </div>
            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs text-slate-600">Clique em Testar para verificar se o coletor consegue se comunicar com o inversor via Modbus TCP.</p>
              <Button
                variant="secondary"
                size="sm"
                icon={<Wifi size={13} />}
                onClick={handleTestConnection}
                loading={isTesting}
              >
                Testar Conexão
              </Button>
            </div>
          </SectionCard>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB: Coleta & Nuvem                                                */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === "coleta" && (
        <div className="space-y-5">
          <SectionCard title="Frequência de Coleta" icon={<Clock size={16} />}>
            <p className="text-xs text-slate-500 mb-4">
              Define com que frequência o coletor lê dados do inversor. Durante o dia (geração ativa) use um
              intervalo curto para ter gráficos detalhados. À noite o inversor entra em standby — use um intervalo
              maior para economizar recursos e evitar falhas de conexão desnecessárias.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Intervalo diurno (segundos)"
                type="number"
                min={2}
                max={300}
                value={cfg.intervalo_normal}
                onChange={(e) => set("intervalo_normal", Number(e.target.value))}
                hint="Mínimo: 2 s. A tela recebe cada leitura; o histórico grava a cada 10 s"
              />
              <Input
                label="Intervalo noturno (segundos)"
                type="number"
                min={60}
                max={3600}
                value={cfg.intervalo_noturno}
                onChange={(e) => set("intervalo_noturno", Number(e.target.value))}
                hint="Recomendado: 300 s (5 min) — quando sem geração"
              />
            </div>
          </SectionCard>

          <SectionCard title="WebSocket — Nuvem" icon={<Wifi size={16} />}>
            <p className="text-xs text-slate-500 mb-4">
              Quando habilitado, os dados de telemetria são enviados em tempo real para um servidor WebSocket
              externo (ex: VPS na nuvem). Isso permite que o dashboard seja acessado de qualquer lugar sem
              expor a API local diretamente na internet.
            </p>
            <div className="space-y-5">
              <Toggle
                label="Habilitar envio via WebSocket"
                checked={cfg.ws_enabled}
                onChange={(v) => set("ws_enabled", v)}
                hint="Quando ativo, os dados são enviados em tempo real ao servidor na nuvem"
              />

              <div className={cfg.ws_enabled ? "space-y-4" : "space-y-4 opacity-40 pointer-events-none"}>
                <Input
                  label="URL do servidor WebSocket"
                  value={cfg.ws_server_url}
                  onChange={(e) => set("ws_server_url", e.target.value)}
                  placeholder="ws://seu-servidor.com:8765/ws/device"
                  hint="Endereço completo do ws_server.py na nuvem/VPS"
                />
                <div className="relative">
                  <Input
                    label="Token de autenticação"
                    type={showToken ? "text" : "password"}
                    value={cfg.ws_secret_token}
                    onChange={(e) => set("ws_secret_token", e.target.value)}
                    placeholder="meu-token-secreto"
                    hint="Deve ser idêntico ao WS_SECRET_TOKEN configurado no servidor"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((v) => !v)}
                    className="absolute right-3 top-[30px] text-xs text-gray-500 hover:text-gray-300"
                  >
                    {showToken ? "ocultar" : "mostrar"}
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <p className="text-xs text-slate-600">Testa a conexão WebSocket via API local (salva antes de testar).</p>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Wifi size={13} />}
                    onClick={handleTestWS}
                    loading={isTestingWS}
                    disabled={!cfg.ws_enabled}
                  >
                    Testar WebSocket
                  </Button>
                </div>
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB: Notificações                                                  */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === "notificacoes" && (
        <div className="space-y-5">
          <SectionCard title="Notificações por Telegram" icon={<Bell size={16} />}>
            <p className="text-xs text-slate-500 mb-5">
              Receba alertas automáticos no seu celular via Telegram. O sistema notifica sobre falhas críticas
              do inversor, temperatura elevada, sobrecorrente nas strings e perda de comunicação.
              Um <strong className="text-slate-300">resumo diário</strong> é enviado automaticamente às 20h.
            </p>

            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <p className="text-sm font-medium text-slate-200">Ativar notificações Telegram</p>
                <p className="text-xs text-slate-500 mt-1">
                  Liga/desliga o envio de alertas e resumo diário
                </p>
              </div>
              <Toggle
                label="Habilitar notificações Telegram"
                checked={cfg.telegram_enabled ?? false}
                onChange={(v) => set("telegram_enabled", v)}
              />
            </div>

            {cfg.telegram_enabled && (
              <>
                {/* Instruções de configuração */}
                <div className="p-4 bg-blue-950/40 border border-blue-800/40 rounded-lg text-xs text-blue-300 space-y-2 mb-5">
                  <p className="font-bold text-blue-200">Como criar um bot Telegram:</p>
                  <ol className="list-decimal ml-4 space-y-1">
                    <li>Abra o Telegram e procure por <code className="bg-slate-800 px-1 rounded">@BotFather</code></li>
                    <li>Envie <code className="bg-slate-800 px-1 rounded">/newbot</code> e siga as instruções</li>
                    <li>Copie o <strong>token</strong> gerado (ex: <code className="bg-slate-800 px-1 rounded">123456:ABC-xyz</code>)</li>
                    <li>Inicie uma conversa com o bot ou adicione a um grupo</li>
                    <li>Acesse <code className="bg-slate-800 px-1 rounded">https://api.telegram.org/bot&lt;TOKEN&gt;/getUpdates</code> para obter o <strong>Chat ID</strong></li>
                  </ol>
                </div>

                <div className="space-y-4">
                  <Input
                    label="Bot Token"
                    value={cfg.telegram_bot_token ?? ""}
                    onChange={(e) => set("telegram_bot_token", e.target.value)}
                    placeholder="123456789:ABC-xyzXYZ..."
                    hint="Token gerado pelo @BotFather"
                    type="password"
                  />
                  <Input
                    label="Chat ID"
                    value={cfg.telegram_chat_id ?? ""}
                    onChange={(e) => set("telegram_chat_id", e.target.value)}
                    placeholder="-1001234567890"
                    hint="ID do grupo/canal (número negativo) ou usuário (número positivo)"
                  />
                  <Input
                    label="Cooldown entre alertas (segundos)"
                    type="number"
                    min={60}
                    value={cfg.telegram_cooldown_s ?? 1800}
                    onChange={(e) => set("telegram_cooldown_s", Number(e.target.value))}
                    hint="Tempo mínimo entre notificações do mesmo tipo — padrão: 1800 s (30 min)"
                  />

                  <div className="pt-2 border-t border-slate-800">
                    <p className="text-xs text-slate-500 mb-3">
                      Salve as configurações antes de testar. A mensagem de teste usa os dados já salvos no servidor.
                    </p>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={async () => {
                          setIsTestingTelegram(true);
                          setTelegramTestResult(null);
                          try {
                            await api.saveConfig(cfg);
                            const res = await api.telegramTest();
                            setTelegramTestResult({ success: res.ok, message: res.message });
                          } catch (e) {
                            const msg = e instanceof Error ? e.message : String(e);
                            setTelegramTestResult({ success: false, message: msg });
                          } finally {
                            setIsTestingTelegram(false);
                          }
                        }}
                        disabled={isTestingTelegram || !cfg.telegram_bot_token || !cfg.telegram_chat_id}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-sm font-semibold text-white transition-colors"
                      >
                        <Send size={14} />
                        {isTestingTelegram ? "Enviando..." : "Enviar mensagem de teste"}
                      </button>
                    </div>

                    {telegramTestResult && (
                      <p className={`text-xs font-medium mt-3 ${telegramTestResult.success ? "text-green-400" : "text-red-400"}`}>
                        {telegramTestResult.success ? "✅" : "❌"} {telegramTestResult.message}
                      </p>
                    )}
                  </div>
                </div>
              </>
            )}
          </SectionCard>

          {/* Tipos de alertas */}
          {cfg.telegram_enabled && (
            <Card>
              <div className="flex items-center gap-2 mb-3">
                <AlertTriangle size={14} className="text-yellow-400" />
                <h3 className="text-sm font-semibold text-white">Alertas monitorados</h3>
              </div>
              <ul className="text-xs text-slate-400 space-y-2">
                {[
                  { emoji: "🔴", label: "Falha crítica do inversor", desc: "status_code = 3 (fault)" },
                  { emoji: "🌡️", label: "Temperatura elevada", desc: "temp_inversor > 75 °C" },
                  { emoji: "⚡", label: "Sobrecorrente nas strings", desc: "i_pv1 ou i_pv2 > 15 A" },
                  { emoji: "📡", label: "Perda de comunicação", desc: "inversor inacessível na rede" },
                  { emoji: "📊", label: "Resumo diário", desc: "enviado automaticamente às 20h" },
                ].map((a) => (
                  <li key={a.label} className="flex items-start gap-2">
                    <span>{a.emoji}</span>
                    <span>
                      <strong className="text-slate-300">{a.label}</strong>
                      <span className="text-slate-600"> — {a.desc}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB: Sistema                                                       */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === "sistema" && (
        <div className="space-y-5">
          <SectionCard title="Informações do Sistema" icon={<Calendar size={16} />}>
            <p className="text-xs text-slate-500 mb-4">
              Data em que o sistema solar entrou em operação. Usada pelo dashboard para calcular a
              <strong className="text-slate-300"> média de geração mensal</strong> e estatísticas acumuladas.
            </p>
            <Input
              label="Data de Início da Geração"
              type="date"
              value={cfg.system_start_date ?? "2025-07-17"}
              onChange={(e) => set("system_start_date", e.target.value)}
              hint="Primeira data com produção real do sistema"
            />
          </SectionCard>

          <SectionCard title="Localização da Instalação" icon={<MapPin size={16} />}>
            <p className="text-xs text-slate-500 mb-4">
              Coordenadas geográficas do local onde os painéis estão instalados. Usadas para calcular
              estimativas de irradiação solar e exibir dados de clima no dashboard.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Latitude"
                type="number"
                step="0.0000001"
                value={cfg.latitude ?? -7.1932314}
                onChange={(e) => set("latitude", Number(e.target.value))}
                placeholder="-7.1932314"
                hint="Latitude decimal (ex: -7.19 = sul do equador)"
              />
              <Input
                label="Longitude"
                type="number"
                step="0.0000001"
                value={cfg.longitude ?? -35.8829929}
                onChange={(e) => set("longitude", Number(e.target.value))}
                placeholder="-35.8829929"
                hint="Longitude decimal (ex: -35.88 = oeste)"
              />
            </div>
            <p className="text-[10px] text-slate-600 mt-2">
              Dica: copie as coordenadas diretamente do Google Maps clicando com o botão direito no local.
            </p>
          </SectionCard>

          <SectionCard title="Banco de Dados" icon={<Database size={16} />}>
            <p className="text-xs text-slate-500 mb-4">
              O sistema usa <strong className="text-slate-300">SQLite</strong> como banco de dados local —
              um único arquivo no disco sem necessidade de servidor separado.
              Caminho relativo ao diretório de execução do coletor.
            </p>
            <Input
              label="Caminho do arquivo SQLite"
              value={cfg.db_path ?? "solar.db"}
              onChange={(e) => set("db_path", e.target.value)}
              placeholder="solar.db"
              hint="Relativo ao diretório do coletor (ex: /data/solar.db para Docker)"
            />
          </SectionCard>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB: Segurança                                                     */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === "seguranca" && (
        <div className="space-y-5">
          <SectionCard title="Login do Dashboard" icon={<ShieldCheck size={16} />}>
            <p className="text-xs text-slate-500 mb-4">
              Credenciais de acesso ao dashboard e à API REST. Ao salvar, o novo usuário e senha são
              aplicados imediatamente no banco de dados. O usuário atual precisará fazer login novamente.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Usuário Administrador"
                value={cfg.admin_user || ""}
                onChange={(e) => set("admin_user", e.target.value)}
                placeholder="admin"
                hint="Nome de usuário para acesso ao sistema"
              />
              <Input
                label="Nova Senha"
                type="password"
                value={cfg.admin_password || ""}
                onChange={(e) => set("admin_password", e.target.value)}
                placeholder="••••••••"
                hint="Deixe em branco para manter a senha atual"
              />
            </div>
            <p className="text-[10px] text-slate-600 mt-3 italic">
              * Use uma senha forte — o dashboard pode estar acessível na rede local.
            </p>
          </SectionCard>

          <SectionCard title="Token JWT" icon={<Key size={16} />}>
            <p className="text-xs text-slate-500 mb-4">
              O sistema usa <strong className="text-slate-300">JSON Web Tokens (JWT)</strong> para autenticar
              as sessões do dashboard e chamadas à API. A chave secreta assina os tokens —
              troque-a em ambientes de produção ou se suspeitar de comprometimento.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2 relative">
                <Input
                  label="Chave Secreta JWT"
                  type={showJwt ? "text" : "password"}
                  value={cfg.jwt_secret_key || ""}
                  onChange={(e) => set("jwt_secret_key", e.target.value)}
                  placeholder="sua-chave-secreta-super-protegida"
                  hint="Mínimo 32 caracteres — troque em produção!"
                />
                <button
                  type="button"
                  onClick={() => setShowJwt((v) => !v)}
                  className="absolute right-3 top-[30px] text-xs text-gray-500 hover:text-gray-300"
                >
                  {showJwt ? "ocultar" : "mostrar"}
                </button>
              </div>
              <Input
                label="Algoritmo de assinatura"
                value={cfg.jwt_algorithm || "HS256"}
                onChange={(e) => set("jwt_algorithm", e.target.value)}
                hint="Padrão: HS256 (HMAC-SHA256)"
              />
              <div>
                <Input
                  label="Expiração do Token (minutos)"
                  type="number"
                  min={60}
                  value={cfg.access_token_expire_minutes ?? 43200}
                  onChange={(e) => set("access_token_expire_minutes", Number(e.target.value))}
                  hint="43200 = 30 dias"
                />
                <p className="text-[10px] text-slate-600 mt-1">
                  ≈ {((cfg.access_token_expire_minutes ?? 43200) / 1440).toFixed(1)} dias de sessão
                </p>
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════ */}
      {/* TAB: Avançado                                                      */}
      {/* ═══════════════════════════════════════════════════════════════════ */}
      {activeTab === "avancado" && (
        <div className="space-y-5">
          <SectionCard title="API REST Local" icon={<Server size={16} />}>
            <p className="text-xs text-slate-500 mb-4">
              Configuração do servidor FastAPI que expõe a telemetria localmente.
              <code className="text-slate-400 bg-slate-800 px-1 mx-1 rounded">0.0.0.0</code>
              aceita conexões de qualquer dispositivo na rede; use
              <code className="text-slate-400 bg-slate-800 px-1 mx-1 rounded">127.0.0.1</code>
              para restringir ao próprio host.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Host da API"
                value={cfg.api_host}
                onChange={(e) => set("api_host", e.target.value)}
                hint="0.0.0.0 = aceita conexões de outros dispositivos"
              />
              <Input
                label="Porta da API"
                type="number"
                value={cfg.api_port}
                onChange={(e) => set("api_port", Number(e.target.value))}
                hint="Padrão: 8000"
              />
            </div>
            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs text-slate-600">Verifica se o servidor da API está acessível neste momento.</p>
              <Button variant="secondary" size="sm" icon={<Server size={13} />} onClick={handleTestAPI} loading={isTestingAPI}>
                Verificar Status da API
              </Button>
            </div>

            {/* Documentação dos endpoints */}
            <div className="mt-6 space-y-3">
              <h3 className="text-xs font-semibold text-gray-300 uppercase tracking-wider">Endpoints disponíveis</h3>
              <div className="bg-gray-900/50 border border-gray-800 rounded-lg overflow-hidden divide-y divide-gray-800 font-mono text-[11px]">
                {[
                  { method: "GET",  path: "/current",         desc: "Telemetria mais recente (tempo real)" },
                  { method: "GET",  path: "/history",         desc: "Série temporal para gráficos. Use ?limit=100 para filtrar." },
                  { method: "GET",  path: "/summary",         desc: "Totais do dia: kWh, pico de potência e temperatura." },
                  { method: "GET",  path: "/ping",            desc: "Verifica se o servidor da API está respondendo." },
                  { method: "POST", path: "/config",          desc: "Atualiza os parâmetros do sistema via JSON payload." },
                  { method: "POST", path: "/test_connection", desc: "Testa comunicação Modbus direta com o inversor." },
                  { method: "POST", path: "/telegram/test",   desc: "Envia mensagem de teste para o Telegram configurado." },
                ].map(({ method, path, desc }) => (
                  <div key={path} className="p-3 hover:bg-gray-800/30 transition-colors">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${method === "GET" ? "bg-green-500/10 text-green-400" : "bg-blue-500/10 text-blue-400"}`}>
                        {method}
                      </span>
                      <span className="text-gray-200">{apiBaseUrl}{path}</span>
                    </div>
                    <p className="text-gray-500 font-sans italic">{desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </SectionCard>

          {/* Registradores Modbus */}
          <Card>
            <button
              type="button"
              className="w-full flex items-center justify-between group"
              onClick={() => setShowModbus((v) => !v)}
            >
              <div className="flex items-center gap-2">
                <span className="text-solar-400"><Database size={16} /></span>
                <h2 className="text-sm font-semibold text-white">Registradores Modbus</h2>
                <span className="text-xs text-gray-500 ml-1">(configuração avançada)</span>
              </div>
              <span className="text-gray-400 group-hover:text-white transition-colors">
                {showModbus ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              </span>
            </button>

            {showModbus && (
              <div className="mt-5 space-y-6">
                <p className="text-xs text-yellow-400/80 bg-yellow-900/20 border border-yellow-800/40 rounded-lg px-3 py-2">
                  ⚠️ Altere apenas se o seu modelo de inversor usar endereços de registradores diferentes do Deye SUN-10K.
                  Valores incorretos podem causar leituras erradas ou falhas de comunicação.
                </p>

                <div>
                  <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Blocos de Leitura</h3>
                  <p className="text-xs text-slate-600 mb-3">
                    O protocolo Solarman lê registradores em blocos contíguos. Ajuste os endereços de início e
                    quantidade conforme o mapa de registradores do seu inversor.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <Input label="Bloco A — Start" type="number" value={cfg.bloco_a_start ?? 58}
                      onChange={(e) => set("bloco_a_start", Number(e.target.value))} hint="Padrão: 58" />
                    <Input label="Bloco A — Count" type="number" value={cfg.bloco_a_count ?? 33}
                      onChange={(e) => set("bloco_a_count", Number(e.target.value))} hint="Padrão: 33" />
                    <div className="hidden sm:block" />
                    <Input label="Bloco B — Start" type="number" value={cfg.bloco_b_start ?? 109}
                      onChange={(e) => set("bloco_b_start", Number(e.target.value))} hint="Padrão: 109" />
                    <Input label="Bloco B — Count" type="number" value={cfg.bloco_b_count ?? 4}
                      onChange={(e) => set("bloco_b_count", Number(e.target.value))} hint="Padrão: 4" />
                    <div className="hidden sm:block" />
                    <Input label="Bloco C — Start" type="number" value={cfg.bloco_c_start ?? 596}
                      onChange={(e) => set("bloco_c_start", Number(e.target.value))} hint="Padrão: 596" />
                    <Input label="Bloco C — Count" type="number" value={cfg.bloco_c_count ?? 20}
                      onChange={(e) => set("bloco_c_count", Number(e.target.value))} hint="Padrão: 20" />
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Status &amp; Energia</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <Input label="REG_STATUS" type="number" value={cfg.reg_status ?? 59}
                      onChange={(e) => set("reg_status", Number(e.target.value))} />
                    <Input label="REG_TEMP" type="number" value={cfg.reg_temp ?? 90}
                      onChange={(e) => set("reg_temp", Number(e.target.value))} />
                    <Input label="REG_E_DIA" type="number" value={cfg.reg_e_dia ?? 60}
                      onChange={(e) => set("reg_e_dia", Number(e.target.value))} />
                    <Input label="REG_E_TOTAL" type="number" value={cfg.reg_e_total ?? 63}
                      onChange={(e) => set("reg_e_total", Number(e.target.value))} />
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">DC — MPPT (Strings PV)</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <Input label="REG_V_PV1" type="number" value={cfg.reg_v_pv1 ?? 109}
                      onChange={(e) => set("reg_v_pv1", Number(e.target.value))} />
                    <Input label="REG_I_PV1" type="number" value={cfg.reg_i_pv1 ?? 110}
                      onChange={(e) => set("reg_i_pv1", Number(e.target.value))} />
                    <Input label="REG_V_PV2" type="number" value={cfg.reg_v_pv2 ?? 111}
                      onChange={(e) => set("reg_v_pv2", Number(e.target.value))} />
                    <Input label="REG_I_PV2" type="number" value={cfg.reg_i_pv2 ?? 112}
                      onChange={(e) => set("reg_i_pv2", Number(e.target.value))} />
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">AC — Grid</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <Input label="REG_V_L1" type="number" value={cfg.reg_v_l1 ?? 73}
                      onChange={(e) => set("reg_v_l1", Number(e.target.value))} />
                    <Input label="REG_V_L2" type="number" value={cfg.reg_v_l2 ?? 0}
                      onChange={(e) => set("reg_v_l2", Number(e.target.value))} hint="0 = não usado" />
                    <Input label="REG_V_L3" type="number" value={cfg.reg_v_l3 ?? 0}
                      onChange={(e) => set("reg_v_l3", Number(e.target.value))} hint="0 = não usado" />
                    <div className="hidden sm:block" />
                    <Input label="REG_I_L1" type="number" value={cfg.reg_i_l1 ?? 76}
                      onChange={(e) => set("reg_i_l1", Number(e.target.value))} />
                    <Input label="REG_I_L2" type="number" value={cfg.reg_i_l2 ?? 0}
                      onChange={(e) => set("reg_i_l2", Number(e.target.value))} hint="0 = não usado" />
                    <Input label="REG_I_L3" type="number" value={cfg.reg_i_l3 ?? 0}
                      onChange={(e) => set("reg_i_l3", Number(e.target.value))} hint="0 = não usado" />
                    <div className="hidden sm:block" />
                    <Input label="REG_F_GRID" type="number" value={cfg.reg_f_grid ?? 79}
                      onChange={(e) => set("reg_f_grid", Number(e.target.value))} />
                    <Input label="REG_P_TOTAL" type="number" value={cfg.reg_p_total ?? 84}
                      onChange={(e) => set("reg_p_total", Number(e.target.value))} />
                    <Input label="REG_PF" type="number" value={cfg.reg_pf ?? 0}
                      onChange={(e) => set("reg_pf", Number(e.target.value))} />
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button icon={<Save size={13} />} onClick={handleSave} loading={isPending}>
                    Salvar Registradores
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ─── Botão salvar final ──────────────────────────────────────────── */}
      <div className="flex justify-end pt-2 pb-8">
        <Button icon={<Save size={14} />} onClick={handleSave} loading={isPending}>
          Salvar Configurações
        </Button>
      </div>

    </div>
  );
}


function SectionCard({
  title, icon, children,
}: {
  title: string; icon: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <Card>
      <div className="flex items-center gap-2 mb-4">
        <span className="text-solar-400">{icon}</span>
        <h2 className="text-sm font-semibold text-white">{title}</h2>
      </div>
      {children}
    </Card>
  );
}
