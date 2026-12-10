"use client";

import { Pause, Play, Square, Volume2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { pickVoice, type SpeechLocale } from "@/lib/speech";

const supported = () => "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

/** Browsers load their voices in the background and announce when they are ready. */
function onVoicesChanged(notify: () => void) {
  if (!supported()) return () => {};
  // Older Safari has no events here, but its voices are ready straight away.
  window.speechSynthesis.addEventListener?.("voiceschanged", notify);
  return () => window.speechSynthesis.removeEventListener?.("voiceschanged", notify);
}

/**
 * Reads a lesson aloud with the device's own voice (no AI, no cost).
 * Hidden when the device has no voice for the lesson's language.
 */
export function ListenButton({ chunks, locale }: { chunks: string[]; locale: SpeechLocale }) {
  const t = useTranslations("learn");
  const [state, setState] = useState<"idle" | "playing" | "paused">("idle");
  const canListen = useSyncExternalStore(
    onVoicesChanged,
    () => supported() && pickVoice(window.speechSynthesis.getVoices(), locale) !== null,
    () => false,
  );
  const mainButton = useRef<HTMLButtonElement>(null);
  const position = useRef(0);
  // Cancelled speech still fires events; a new run number makes the old ones be ignored.
  const run = useRef(0);
  // Chrome drops the "end" event if the utterance is garbage-collected while speaking.
  const speaking = useRef<SpeechSynthesisUtterance | null>(null);

  function silence() {
    run.current++;
    speaking.current = null;
    window.speechSynthesis.cancel();
  }

  useEffect(
    () => () => {
      run.current++;
      if (speaking.current) window.speechSynthesis.cancel();
    },
    [],
  );

  function play() {
    silence();
    const thisRun = run.current;
    const voice = pickVoice(window.speechSynthesis.getVoices(), locale);
    const speak = (i: number) => {
      if (i >= chunks.length) {
        position.current = 0;
        speaking.current = null;
        setState("idle");
        return;
      }
      position.current = i;
      const u = new SpeechSynthesisUtterance(chunks[i]);
      u.lang = voice?.lang ?? locale;
      u.voice = voice;
      u.onend = () => {
        if (run.current === thisRun) speak(i + 1);
      };
      u.onerror = () => {
        if (run.current !== thisRun) return;
        stop();
        toast.error(t("listenFailed"));
      };
      speaking.current = u;
      window.speechSynthesis.speak(u);
    };
    setState("playing");
    speak(position.current);
  }

  // Cancels instead of using the browser's pause, which doesn't work on Android.
  function pause() {
    silence();
    setState("paused");
  }

  function stop() {
    silence();
    position.current = 0;
    setState("idle");
  }

  if (!canListen || chunks.length === 0) return null;

  const main = {
    idle: { icon: Volume2, label: t("listen") },
    playing: { icon: Pause, label: t("listenPause") },
    paused: { icon: Play, label: t("listenResume") },
  }[state];

  return (
    <>
      <Button ref={mainButton} variant="outline" onClick={state === "playing" ? pause : play}>
        <main.icon aria-hidden="true" />
        {main.label}
      </Button>
      {state !== "idle" && (
        <Button
          variant="ghost"
          onClick={() => {
            stop();
            mainButton.current?.focus();
          }}
        >
          <Square aria-hidden="true" />
          {t("listenStop")}
        </Button>
      )}
    </>
  );
}
