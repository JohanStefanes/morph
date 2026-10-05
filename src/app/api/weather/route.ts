import { LRU, normalizeKey } from "@/lib/lru";
import type { WeatherReport } from "@/lib/parse/weather";

export const runtime = "nodejs";

// Open-Meteo: free, no key. A week of days is one request either way. Forecasts change slowly, so ten minutes of caching is plenty.
const TTL = 10 * 60_000;
const cache = new LRU<string, { at: number; report: WeatherReport | null }>(200);

type GeoHit = { name: string; latitude: number; longitude: number; country?: string; admin1?: string };

async function report(place: string, signal: AbortSignal): Promise<WeatherReport | null> {
  const geo = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&name=${encodeURIComponent(place)}`, { signal });
  if (!geo.ok) throw new Error(`geocoding ${geo.status}`);
  const hit = ((await geo.json()) as { results?: GeoHit[] }).results?.[0];
  if (!hit) return null;

  const q = new URLSearchParams({
    latitude: String(hit.latitude),
    longitude: String(hit.longitude),
    current: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day",
    daily: "temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max",
    timezone: "auto",
    forecast_days: "7",
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal });
  if (!res.ok) throw new Error(`forecast ${res.status}`);
  const f = await res.json();
  return {
    place: hit.name,
    region: [hit.admin1 !== hit.name ? hit.admin1 : null, hit.country].filter(Boolean).join(", ") || null,
    current: {
      temp: f.current.temperature_2m,
      feels: f.current.apparent_temperature,
      code: f.current.weather_code,
      wind: f.current.wind_speed_10m,
      isDay: f.current.is_day === 1,
    },
    days: (f.daily.time as string[]).map((date, i) => ({
      date,
      max: f.daily.temperature_2m_max[i],
      min: f.daily.temperature_2m_min[i],
      code: f.daily.weather_code[i],
      rain: f.daily.precipitation_probability_max[i] ?? 0,
    })),
  };
}

export async function GET(request: Request) {
  const place = new URL(request.url).searchParams.get("place")?.slice(0, 80) ?? "";
  const key = normalizeKey(place);
  if (key.length < 2) return Response.json({ error: "Expected ?place=" }, { status: 400 });

  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return Response.json({ report: hit.report });

  try {
    const r = await report(key, AbortSignal.any([request.signal, AbortSignal.timeout(5000)]));
    cache.set(key, { at: Date.now(), report: r });
    return Response.json({ report: r });
  } catch (err) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    console.warn(`[weather] ${key}: ${err instanceof Error ? err.message : String(err)}`);
    return Response.json({ error: "Weather is unavailable right now" }, { status: 502 });
  }
}
