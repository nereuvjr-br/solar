"use client";

import { Activity, ShieldAlert, Wifi, XCircle } from "lucide-react";
import { TelemetryRecord } from "@/types/telemetry";

interface GridHealthProps {
  data: TelemetryRecord;
}

export function GridHealth({ data }: GridHealthProps) {
  const isGenerating = ((data.p_pv1 ?? 0) + (data.p_pv2 ?? 0)) > 50 || data.status_code === 2;

  // Detector de fases ativas (para inversor monofásico a V_L2 e V_L3 serão 0)
  const activePhases = [data.v_l1, data.v_l2, data.v_l3].filter(v => v > 10);
  const avgVac = activePhases.length > 0 
    ? activePhases.reduce((a, b) => a + b, 0) / activePhases.length 
    : 0;
  
  const isOverVoltage   = isGenerating && (data.v_l1 > 255 || data.v_l2 > 255 || data.v_l3 > 255);
  const isWarningVoltage = isGenerating && !isOverVoltage && activePhases.some(v => v < 205 || v > 245);
  
  // Lógica do disjuntor: V_PV > 150V && V_AC < 50V — só relevante se gerando
  const isBreakerTripped = isGenerating && (data.v_pv1 > 150 || data.v_pv2 > 150) && (avgVac < 50);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 h-full w-full space-y-4">
      <h3 className="text-sm font-medium text-slate-400 uppercase tracking-wider mb-2">
        Saúde da Rede e Sistema
      </h3>

      <div className="grid grid-cols-2 gap-4">
        <div className="p-3 bg-slate-800 rounded-lg">
          <p className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">
            {activePhases.length > 1 ? "Voltagem AC (Fase 1)" : "Voltagem AC"}
          </p>
          <div className="flex items-baseline gap-1">
            <span className={`text-2xl font-bold ${
              !isGenerating ? 'text-slate-500' :
              isOverVoltage ? 'text-red-500' : isWarningVoltage ? 'text-yellow-500' : 'text-green-500'
            }`}>
              {isGenerating ? data.v_l1.toFixed(1) : "—"}
            </span>
            {isGenerating && <span className="text-xs text-slate-400">V</span>}
          </div>
        </div>
        <div className="p-3 bg-slate-800 rounded-lg">
          <p className="text-[10px] text-slate-500 uppercase tracking-wider mb-1">Frequência</p>
          <div className="flex items-baseline gap-1">
            <span className={`text-2xl font-bold ${isGenerating ? 'text-slate-100' : 'text-slate-500'}`}>
              {isGenerating ? data.f_grid.toFixed(2) : "—"}
            </span>
            {isGenerating && <span className="text-xs text-slate-400">Hz</span>}
          </div>
        </div>
      </div>

      {activePhases.length > 1 && (
        <div className="p-3 bg-slate-800/50 rounded-lg border border-slate-700/50">
           <div className="flex justify-between text-[10px] text-slate-500 uppercase font-bold">
              <span>L2: {data.v_l2.toFixed(1)}V</span>
              <span>L3: {data.v_l3.toFixed(1)}V</span>
           </div>
        </div>
      )}

      <div className="space-y-3">
        {/* Alertas */}
        {isBreakerTripped && (
          <div className="p-3 bg-red-600 rounded-lg flex items-center gap-3 animate-pulse border-2 border-red-400">
            <XCircle className="text-white shrink-0" size={24} />
            <p className="text-sm font-bold text-white uppercase leading-none">
              ALERTA: DISJUNTOR AC DESATIVADO
            </p>
          </div>
        )}

        {isOverVoltage && (
          <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-lg flex items-center gap-3">
             <ShieldAlert className="text-red-500 shrink-0" size={20} />
             <p className="text-xs text-red-200">
                Sobretensão Detectada! Verifique a rede externa.
             </p>
          </div>
        )}

        {isWarningVoltage && (
           <div className="p-3 bg-yellow-500/10 border border-yellow-500/20 rounded-lg flex items-center gap-3">
              <ShieldAlert className="text-yellow-500 shrink-0" size={20} />
              <p className="text-xs text-yellow-200">
                 Alerta de Voltagem: Níveis de rede instáveis.
              </p>
           </div>
        )}

        {/* Standby noturno */}
        {!isGenerating && (
          <div className="p-3 bg-slate-800/50 border border-slate-700/40 rounded-lg flex items-center gap-3">
             <Wifi className="text-slate-500 shrink-0" size={20} />
             <p className="text-xs text-slate-400">
                Sem geração — inversor em standby.
             </p>
          </div>
        )}

        {/* Status Normal */}
        {isGenerating && !isOverVoltage && !isWarningVoltage && !isBreakerTripped && (
          <div className="p-3 bg-green-500/10 border border-green-500/20 rounded-lg flex items-center gap-3">
             <Wifi className="text-green-500 shrink-0" size={20} />
             <p className="text-xs text-green-200">
                Rede Estável — Operação Normal.
             </p>
          </div>
        )}
      </div>
    </div>
  );
}
