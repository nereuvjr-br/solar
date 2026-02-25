// src/hooks/useWeather.ts — Dados climáticos via Open-Meteo (gratuito, sem chave)
import useSWR from "swr";

export interface WeatherData {
  temperature:       number;   // °C
  apparent_temp:     number;   // Sensação térmica °C
  humidity:          number;   // %
  wind_speed:        number;   // km/h
  cloud_cover:       number;   // % cobertura de nuvens
  weather_code:      number;   // WMO code
  is_day:            number;   // 1 = dia, 0 = noite
  solar_radiation:   number;   // W/m² irradiância direta
  precipitation:     number;   // mm última hora
  // Previsão horária das próximas 6h
  forecast: Array<{
    time:           string;
    temp:           number;
    weather_code:   number;
    solar_radiation: number;
    precipitation:  number;
  }>;
}

// Descrições WMO simplificadas (pt-BR)
export const WMO_LABEL: Record<number, string> = {
  0:  "Céu limpo",
  1:  "Predomin. limpo",
  2:  "Parcialmente nublado",
  3:  "Nublado",
  45: "Nevoeiro",
  48: "Nevoeiro com geada",
  51: "Chuvisco leve",
  53: "Chuvisco moderado",
  55: "Chuvisco intenso",
  61: "Chuva leve",
  63: "Chuva moderada",
  65: "Chuva forte",
  71: "Neve leve",
  73: "Neve moderada",
  75: "Neve forte",
  80: "Pancadas leves",
  81: "Pancadas moderadas",
  82: "Pancadas fortes",
  95: "Trovoada",
  96: "Trovoada c/ granizo",
  99: "Trovoada c/ granizo forte",
};

// Ícone emoji por código WMO
export const WMO_ICON: Record<number, string> = {
  0:  "☀️",
  1:  "🌤️",
  2:  "⛅",
  3:  "☁️",
  45: "🌫️",
  48: "🌫️",
  51: "🌦️",
  53: "🌦️",
  55: "🌧️",
  61: "🌧️",
  63: "🌧️",
  65: "🌧️",
  71: "🌨️",
  73: "🌨️",
  75: "❄️",
  80: "🌦️",
  81: "🌧️",
  82: "⛈️",
  95: "⛈️",
  96: "⛈️",
  99: "⛈️",
};

export function wmoIcon(code: number): string {
  return WMO_ICON[code] ?? "🌡️";
}
export function wmoLabel(code: number): string {
  return WMO_LABEL[code] ?? "Desconhecido";
}

const WEATHER_URL = (lat: number, lon: number) =>
  `https://api.open-meteo.com/v1/forecast` +
  `?latitude=${lat}&longitude=${lon}` +
  `&current=temperature_2m,apparent_temperature,relative_humidity_2m,` +
  `wind_speed_10m,cloud_cover,weather_code,is_day,` +
  `direct_radiation,precipitation` +
  `&hourly=temperature_2m,weather_code,direct_radiation,precipitation` +
  `&hourly_units=temperature_2m=celsius` +
  `&forecast_days=1&timezone=America%2FSao_Paulo`;

async function fetchWeather(lat: number, lon: number): Promise<WeatherData> {
  const res = await fetch(WEATHER_URL(lat, lon));
  if (!res.ok) throw new Error("Falha ao obter dados meteorológicos");
  const json = await res.json();

  const c = json.current;

  // Pega próximas 6 horas da previsão horária
  const now = new Date();
  const hourly = json.hourly;
  const forecast = (hourly.time as string[])
    .map((t: string, i: number) => ({
      time:            t,
      temp:            hourly.temperature_2m[i] as number,
      weather_code:    hourly.weather_code[i] as number,
      solar_radiation: hourly.direct_radiation[i] as number,
      precipitation:   hourly.precipitation[i] as number,
    }))
    .filter((h) => {
      const d = new Date(h.time);
      const diff = (d.getTime() - now.getTime()) / 3600000;
      return diff >= 0 && diff <= 6;
    })
    .slice(0, 6);

  return {
    temperature:     c.temperature_2m,
    apparent_temp:   c.apparent_temperature,
    humidity:        c.relative_humidity_2m,
    wind_speed:      c.wind_speed_10m,
    cloud_cover:     c.cloud_cover,
    weather_code:    c.weather_code,
    is_day:          c.is_day,
    solar_radiation: c.direct_radiation,
    precipitation:   c.precipitation,
    forecast,
  };
}

// Lat/lon default São Paulo — o componente pode sobrescrever via props
export function useWeather(lat = -23.55, lon = -46.63) {
  const { data, error, isLoading } = useSWR(
    `weather-${lat}-${lon}`,
    () => fetchWeather(lat, lon),
    {
      refreshInterval: 10 * 60 * 1000, // atualiza a cada 10 min
      revalidateOnFocus: false,
    }
  );

  return { weather: data ?? null, error, isLoading };
}
