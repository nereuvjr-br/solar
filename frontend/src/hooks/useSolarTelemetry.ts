"use client";
// src/hooks/useSolarTelemetry.ts — Hook WebSocket tempo real

import { useEffect, useRef, useState, useCallback } from "react";
import type { TelemetryRecord } from "@/types/telemetry";
import mockData from "../config/mockData.json";

export type ConnectionStatus = "connecting" | "online" | "offline" | "mock";

const RECONNECT_DELAY_MS = 3000;
const SESSAO_ENCERRADA = 4401;
const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK === "true";

export function useSolarTelemetry() {
  const [data, setData]     = useState<TelemetryRecord | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>(USE_MOCK ? "mock" : "connecting");

  const wsRef      = useRef<WebSocket | null>(null);
  const timerRef   = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const connect = useCallback(() => {
    if (!mountedRef.current) return;
    // Mesmo endereço do painel: funciona na rede local e no domínio com https
    const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/dashboard`;
    setStatus("connecting");

    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen  = () => { if (mountedRef.current) setStatus("online"); };

    ws.onmessage = (ev) => {
      if (!mountedRef.current) return;
      try {
        const msg = JSON.parse(ev.data as string);
        if (msg.type === "telemetry" && msg.payload) {
          setData(msg.payload as TelemetryRecord);
          setStatus("online");
        }
      } catch { /* ignora JSON inválido */ }
    };

    ws.onclose = (ev) => {
      if (!mountedRef.current) return;
      setStatus("offline");
      if (ev.code === SESSAO_ENCERRADA) {
        window.location.replace("/login");
        return;
      }
      timerRef.current = setTimeout(connect, RECONNECT_DELAY_MS);
    };

    ws.onerror = () => ws.close();
  }, []);

  useEffect(() => {
    if (USE_MOCK) {
      setData(mockData as TelemetryRecord);
      setStatus("mock");
      return;
    }
    mountedRef.current = true;
    connect();
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      wsRef.current?.close();
    };
  }, [connect]);

  return { data, status };
}
