"use client";

import { Sun, Zap, Share2 } from "lucide-react";
import { TelemetryRecord } from "@/types/telemetry";

interface EnergyFlowProps {
  data: TelemetryRecord;
}

export function EnergyFlow({ data }: EnergyFlowProps) {
  const isGenerating = data.p_ativa_total > 0;
  
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 relative overflow-hidden w-full h-full flex flex-col justify-center">
      <h3 className="text-sm font-medium text-slate-400 mb-3 uppercase tracking-wider">
        Fluxo de Energia
      </h3>

      <div className="flex items-center justify-between relative">
        {/* Painéis DC */}
        <div className="flex flex-col items-center z-10">
          <div className={`p-4 rounded-full ${isGenerating ? 'bg-yellow-500/20 text-yellow-500 animate-pulse' : 'bg-slate-800 text-slate-500'}`}>
            <Sun size={32} />
          </div>
          <span className="mt-2 text-xs font-semibold text-slate-300">PAINÉIS (DC)</span>
          <span className="text-lg font-bold text-white">
            {(data.p_pv1 + data.p_pv2).toLocaleString()} W
          </span>
        </div>

        {/* Linha DC -> Inversor */}
        <div className="flex-1 h-1 bg-slate-800 relative overflow-hidden mx-4">
          {isGenerating && (
            <div className="absolute inset-0 bg-yellow-400/50 animate-flow-right" 
                 style={{ width: '30%', animation: 'flow-right 2s linear infinite' }} />
          )}
        </div>

        {/* Inversor */}
        <div className="flex flex-col items-center z-10">
          <div className={`p-4 rounded-full ${isGenerating ? 'bg-solar-500/20 text-solar-500' : 'bg-slate-800 text-slate-500'}`}>
            <Zap size={32} />
          </div>
          <span className="mt-2 text-xs font-semibold text-slate-300">INVERSOR</span>
          <span className="text-lg font-bold text-white">
            {data.p_ativa_total.toLocaleString()} W
          </span>
        </div>

        {/* Linha Inversor -> Rede */}
        <div className="flex-1 h-1 bg-slate-800 relative overflow-hidden mx-4">
          {isGenerating && (
            <div className="absolute inset-0 bg-solar-400/50 animate-flow-right"
                 style={{ width: '30%', animation: 'flow-right 2s linear infinite' }} />
          )}
        </div>

        {/* Rede AC */}
        <div className="flex flex-col items-center z-10">
          <div className={`p-4 rounded-full ${isGenerating ? 'bg-blue-500/20 text-blue-500' : 'bg-slate-800 text-slate-500'}`}>
            <Share2 size={32} />
          </div>
          <span className="mt-2 text-xs font-semibold text-slate-300">REDE (AC)</span>
          <div className="flex items-center gap-1">
             <span className="text-lg font-bold text-white">
                {isGenerating ? 'INJETANDO' : 'STANDBY'}
             </span>
             {isGenerating && <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />}
          </div>
        </div>
      </div>
      
      <style jsx>{`
        @keyframes flow-right {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(333%); }
        }
        .animate-flow-right {
          animation: flow-right 1.5s linear infinite;
        }
      `}</style>
    </div>
  );
}
