"use client";

import { useState, useEffect } from "react";
import { Laptop, ArrowUpRight, TrendingUp } from "lucide-react";
import { TelemetryRecord } from "@/types/telemetry";

interface ProxmoxOffsetProps {
  data: TelemetryRecord;
}

export function ProxmoxOffset({ data }: ProxmoxOffsetProps) {
  const [labConsumption, setLabConsumption] = useState(150);
  const [percentage, setPercentage] = useState(0);

  useEffect(() => {
    if (labConsumption > 0) {
      setPercentage((data.p_ativa_total / labConsumption) * 100);
    } else {
      setPercentage(0);
    }
  }, [data.p_ativa_total, labConsumption]);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 h-full flex flex-col justify-between">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-sm font-medium text-slate-400 uppercase tracking-wider">
          Calculadora Offset Home Lab
        </h3>
        <Laptop className="text-solar-400" size={20} />
      </div>

      <div className="flex flex-col gap-4 mt-2">
        <div className="flex items-center gap-2">
           <input
             type="number"
             value={labConsumption}
             onChange={(e) => setLabConsumption(Number(e.target.value))}
             className="w-24 bg-slate-800 border border-slate-700 rounded-md px-3 py-1 text-slate-200 text-sm focus:outline-none focus:border-solar-500"
           />
           <span className="text-xs text-slate-500 font-medium">W (Consumo Proxmox)</span>
        </div>

        <div className="bg-solar-500/10 border border-solar-500/20 rounded-lg p-4 flex flex-col items-center justify-center">
           <span className={`text-4xl font-black ${percentage >= 100 ? 'text-solar-400' : 'text-slate-400'}`}>
              {percentage.toFixed(0)}%
           </span>
           <div className="flex items-center gap-1.5 mt-1 text-[10px] text-slate-300 font-bold uppercase tracking-wider">
              {percentage >= 100 ? (
                <>
                  <TrendingUp size={12} className="text-green-500" />
                  Sobra Solar Detectada
                </>
              ) : (
                <>
                  <ArrowUpRight size={12} className="text-yellow-500 rotate-90" />
                  Déficit Solar Detectado
                </>
              )}
           </div>
        </div>

        <p className="text-xs text-slate-400 mt-2 text-center italic">
          "Seu Home Lab está operando com <span className="text-solar-400 font-bold">{percentage.toFixed(0)}%</span> de sobra solar"
        </p>
      </div>
    </div>
  );
}
