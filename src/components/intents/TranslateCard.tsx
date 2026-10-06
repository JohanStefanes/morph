"use client";

import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LANGUAGES, languageName, translationKey, translations, type TranslateData, type Translation } from "@/lib/parse/translate";
import { Chip, Field, Meta, Missing } from "./shared";
import type { CardProps } from "./types";

type State = { status: "loading" } | { status: "done"; translation: Translation } | { status: "error"; message: string };

function useTranslation(text: string, to: string | null): State {
  const key = translationKey(text, to);
  const [last, setLast] = useState<{ key: string; state: State } | null>(null);
  useEffect(() => {
    if (!text || translations.has(key)) return;
    const ctrl = new AbortController();
    // The text changes on every keystroke: wait for a pause before asking.
    const id = setTimeout(async () => {
      try {
        const q = new URLSearchParams({ text });
        if (to) q.set("to", to);
        const res = await fetch(`/api/translate?${q}`, { signal: ctrl.signal });
        const body = (await res.json()) as { translation?: Translation; error?: string };
        if (!res.ok || !body.translation) throw new Error(body.error ?? String(res.status));
        translations.set(key, body.translation);
        setLast({ key, state: { status: "done", translation: body.translation } });
      } catch (err) {
        if (ctrl.signal.aborted) return;
        const message = err instanceof Error && !/^\d+$/.test(err.message) ? err.message : "Couldn’t reach the translator. Try again in a moment.";
        setLast({ key, state: { status: "error", message } });
      }
    }, 400);
    return () => {
      clearTimeout(id);
      ctrl.abort();
    };
  }, [text, to, key]);
  const cached = translations.get(key);
  if (cached) return { status: "done", translation: cached };
  return last?.key === key ? last.state : { status: "loading" };
}

export function TranslateCard({ data, interactive }: CardProps<TranslateData>) {
  // A language picked on the card, until the typed text changes.
  const [picked, setPicked] = useState<string | null>(null);
  const [prev, setPrev] = useState(data);
  if (prev.text !== data.text || prev.to !== data.to) {
    setPrev(data);
    setPicked(null);
  }
  const to = picked ?? data.to;
  const state = useTranslation(data.text, to);

  if (!data.text) {
    return (
      <Field index={0}>
        <Missing>Type what to translate, like “translate good morning to french”</Missing>
      </Field>
    );
  }

  const shownTo = state.status === "done" ? state.translation.to : to;
  const from = state.status === "done" ? languageName(state.translation.from) : null;

  return (
    <div className="flex flex-col gap-3">
      <Field index={0}>
        <Meta className="line-clamp-2">{data.text}</Meta>
      </Field>
      <Field index={1} className="min-h-7">
        {state.status === "loading" && <Missing>Translating…</Missing>}
        {state.status === "error" && <Missing>{state.message}</Missing>}
        {state.status === "done" && (
          <p lang={state.translation.to} className="text-[22px] leading-[30px] font-semibold tracking-tight text-balance">
            {state.translation.text}
          </p>
        )}
      </Field>
      <Field index={2} className="flex flex-wrap items-center gap-2">
        {from && <Chip>{from}</Chip>}
        {from && <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />}
        <Select value={shownTo ?? ""} onValueChange={setPicked} disabled={!interactive}>
          <SelectTrigger size="sm" aria-label="Translate into" className="h-7 w-fit gap-1 border-none bg-secondary px-2.5 text-[13px] font-medium text-ink-2 shadow-none">
            <SelectValue placeholder="Auto" />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(LANGUAGES).map(([code, name]) => (
              <SelectItem key={code} value={code}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}
