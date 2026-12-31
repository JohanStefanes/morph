"use client";

import { useState } from "react";
import { Slider } from "@/components/ui/slider";
import { hexToOklch, shades, withLightness } from "@/lib/color";
import type { ColorData } from "@/lib/parse/color";
import { cn } from "@/lib/utils";
import { Field, Meta, Missing, useHero, useStage } from "./shared";
import type { CardProps } from "./types";

export function ColorPicker({ data, interactive }: CardProps<ColorData>) {
  const [lightness, setLightness] = useState<number | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  // Reset local edits when the parsed color changes.
  const [prevHex, setPrevHex] = useState(data.hex);
  if (prevHex !== data.hex) {
    setPrevHex(data.hex);
    setLightness(null);
    setPicked(null);
  }

  const base = picked ?? data.hex ?? "#888888";
  const baseL = hexToOklch(base)?.l ?? 0.6;
  const hex = lightness === null ? base : withLightness(base, lightness);
  useStage(data.hex ? { hex } : {});
  useHero(data.hex ? { text: hex.toUpperCase(), size: "value" } : { text: "—", size: "value", muted: true });

  if (!data.hex) {
    return (
      <Field index={0}>
        <Missing>Type a hex code like #ff6b35 or a color name</Missing>
      </Field>
    );
  }

  const steps = shades(data.hex);

  return (
    <div className="flex flex-col gap-4">
      <Field index={0}>
        <Meta className="capitalize">{data.name ?? (data.source === "mood" ? "Picked from the mood" : data.source?.toUpperCase())}</Meta>
      </Field>

      <Field index={1} className="flex flex-wrap gap-1.5">
        {steps.map((s) => (
          <button
            key={s}
            type="button"
            disabled={!interactive}
            aria-label={`Use ${s}`}
            aria-pressed={base === s}
            onClick={() => {
              setPicked(s);
              setLightness(null);
            }}
            className={cn(
              "focus-visible:outline-ring size-8 rounded-full shadow-[inset_0_0_0_1px_var(--swatch-outline)] transition-[scale] duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.96]",
              base === s && "ring-foreground ring-offset-card ring-2 ring-offset-2",
            )}
            style={{ backgroundColor: s }}
          />
        ))}
      </Field>

      <Field index={2} className="flex items-center gap-3">
        <Meta className="w-16">Lightness</Meta>
        <Slider
          className="max-w-56"
          disabled={!interactive}
          min={10}
          max={96}
          step={1}
          value={[Math.round((lightness ?? baseL) * 100)]}
          onValueChange={([v]) => setLightness(v / 100)}
          aria-label="Lightness"
        />
      </Field>
    </div>
  );
}
