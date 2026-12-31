"use client";

import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Moon, Sun, Umbrella, Wind, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { localPlace, skyFor, type Sky, type WeatherData, type WeatherReport } from "@/lib/parse/weather";
import { Chip, Field, HeroNumber, Meta, Missing, useStage } from "./shared";
import type { CardProps } from "./types";

const SKY_ICON: Record<Sky, LucideIcon> = {
  clear: Sun,
  partly: CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  storm: CloudLightning,
};
const NIGHT_ICON: Partial<Record<Sky, LucideIcon>> = { clear: Moon, partly: CloudMoon };

const deg = (n: number) => `${Math.round(n)}°`;

/** "Today", "Tomorrow", then weekday names, counted from the place's own first forecast date. */
function dayName(date: string, first: string) {
  const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
  const offset = Math.round((utc(date) - utc(first)) / 86_400_000);
  if (offset === 0) return "Today";
  if (offset === 1) return "Tomorrow";
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" });
}

/** "next 3 days": one column per day. */
function Forecast({ report, days }: { report: WeatherReport; days: WeatherReport["days"] }) {
  const first = report.days[0].date;
  return (
    <div className="flex flex-col gap-3">
      <Field index={0}>
        <Chip>{report.place}</Chip>
      </Field>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
        {days.map((d, i) => {
          const { sky, label } = skyFor(d.code);
          const Icon = SKY_ICON[sky];
          return (
            <Field key={d.date} index={i + 1} className="flex min-w-0 flex-col items-center gap-1 text-center">
              <Meta>{dayName(d.date, first)}</Meta>
              <Icon className="size-6 text-ink-2" aria-label={label} />
              <span className="font-medium tabular-nums">{`${deg(d.max)} / ${deg(d.min)}`}</span>
              <Meta className="flex items-center gap-1">
                <Umbrella className="size-3" aria-hidden />
                {`${Math.round(d.rain)}%`}
              </Meta>
            </Field>
          );
        })}
      </div>
    </div>
  );
}

type State = { status: "loading" } | { status: "done"; report: WeatherReport | null } | { status: "error" };

/** Shared across cards so the ghost preview and the committed card don't fetch twice. */
const reports = new Map<string, WeatherReport | null>();

function useWeather(place: string | null): State {
  const key = place?.toLowerCase() ?? "";
  // The last answer and which place it was for; anything else is still loading.
  const [last, setLast] = useState<{ key: string; state: State } | null>(null);
  useEffect(() => {
    if (!place || reports.has(key)) return;
    const ctrl = new AbortController();
    // The place changes on every keystroke ("zu", "zur", …): wait for a pause before asking.
    const id = setTimeout(async () => {
      try {
        const res = await fetch(`/api/weather?place=${encodeURIComponent(place)}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const { report } = (await res.json()) as { report: WeatherReport | null };
        reports.set(key, report);
        setLast({ key, state: { status: "done", report } });
      } catch {
        if (!ctrl.signal.aborted) setLast({ key, state: { status: "error" } });
      }
    }, 350);
    return () => {
      clearTimeout(id);
      ctrl.abort();
    };
  }, [place, key]);
  if (reports.has(key)) return { status: "done", report: reports.get(key)! };
  return last?.key === key ? last.state : { status: "loading" };
}

export function WeatherCard({ data }: CardProps<WeatherData>) {
  const place = data.place ?? localPlace();
  const state = useWeather(place);
  const report = state.status === "done" ? state.report : null;
  const first = report?.days[data.day === "tomorrow" ? 1 : 0];
  const live = data.day === "now" && data.span <= 1;
  useStage(report && first ? { sky: skyFor(live ? report.current.code : first.code).sky, night: live && !report.current.isDay } : {});

  if (!place) {
    return (
      <Field index={0}>
        <Missing>Add a place, like “weather in zurich”</Missing>
      </Field>
    );
  }
  if (state.status === "loading") {
    return (
      <Field index={0}>
        <Missing>Checking the weather in {place}…</Missing>
      </Field>
    );
  }
  if (state.status === "error") {
    return (
      <Field index={0}>
        <Missing>Couldn’t reach the weather service. Try again in a moment.</Missing>
      </Field>
    );
  }
  const r = state.report;
  if (!r) {
    return (
      <Field index={0}>
        <Missing>No place called “{place}” found</Missing>
      </Field>
    );
  }

  const start = data.day === "tomorrow" ? 1 : 0;
  if (data.span > 1) return <Forecast report={r} days={r.days.slice(start, start + data.span)} />;

  const day = r.days[start];
  const showNow = data.day === "now";
  const code = showNow ? r.current.code : day.code;
  const { sky, label } = skyFor(code);
  const Icon = (showNow && !r.current.isDay && NIGHT_ICON[sky]) || SKY_ICON[sky];

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <Field index={0} className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <Icon className="size-8 text-ink-2" aria-hidden />
          <HeroNumber>{showNow ? deg(r.current.temp) : `${deg(day.max)} / ${deg(day.min)}`}</HeroNumber>
        </div>
        <Meta>
          {label}
          {showNow ? ` · feels like ${deg(r.current.feels)}` : data.day === "tomorrow" ? " tomorrow" : " today"}
        </Meta>
      </Field>
      <Field index={1} className="flex flex-col items-end gap-2">
        <Chip>{r.place}</Chip>
        <div className="flex flex-wrap justify-end gap-2">
          {showNow && <Chip>{`${deg(day.max)} / ${deg(day.min)}`}</Chip>}
          <Chip icon={Umbrella}>{`${Math.round(day.rain)}%`}</Chip>
          {showNow && <Chip icon={Wind}>{`${Math.round(r.current.wind)} km/h`}</Chip>}
        </div>
      </Field>
    </div>
  );
}
