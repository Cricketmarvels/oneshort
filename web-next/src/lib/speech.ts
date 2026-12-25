/**
 * Speaking instead of typing, with the speech-to-text that is built into the phone's browser (the Web Speech API).
 * OneShort receives only the words: the sound is handled by the browser (which may use its maker's service) and is
 * never recorded, sent to or kept by OneShort. Where the browser has no speech-to-text, `speechSupported()` is false
 * and no microphone button is drawn.
 */
import { useCallback, useEffect, useRef, useState } from "react";

type Result = { isFinal: boolean; 0: { transcript: string } };
type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<Result> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};
type Ctor = new () => Recognition;
const ctor = (): Ctor | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
export const speechSupported = () => ctor() !== null;

export type SpeechLang = "en-IN" | "hi-IN";
const LANG_KEY = "oneshort.voice.lang";
export function savedSpeechLang(): SpeechLang { try { return localStorage.getItem(LANG_KEY) === "hi-IN" ? "hi-IN" : "en-IN"; } catch { return "en-IN"; } }
export function saveSpeechLang(l: SpeechLang) { try { localStorage.setItem(LANG_KEY, l); } catch { /* private mode */ } }

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is switched off for OneShort. Allow it in your browser settings, then try again.",
  "service-not-allowed": "Speaking isn't available in this browser right now. You can type instead.",
  "no-speech": "We didn't hear anything. Tap the microphone and try again.",
  "audio-capture": "We couldn't reach a microphone on this device.",
  network: "Speaking needs an internet connection. You can type instead.",
  "language-not-supported": "This browser can't listen in that language. Try the other one, or type instead.",
};

/** Listen once: `onFinal` gets the words when the speaker stops. Nothing else happens with them here. */
export function useDictation(onFinal: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");          // words so far, while still listening
  const [problem, setProblem] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const done = useRef(onFinal);
  useEffect(() => { done.current = onFinal; }, [onFinal]);
  useEffect(() => () => { rec.current?.abort(); }, []);   // leaving the screen stops the microphone

  const stop = useCallback(() => rec.current?.stop(), []);
  const start = useCallback((lang: SpeechLang) => {
    const C = ctor();
    if (!C || rec.current) return;
    const r = new C();
    r.lang = lang; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
    let final = "";
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]!;
        if (res.isFinal) final += `${res[0].transcript} `; else interim += res[0].transcript;
      }
      setHeard(`${final}${interim}`.trim());
    };
    r.onerror = (e) => { if (e.error !== "aborted") setProblem(PROBLEMS[e.error] ?? "We couldn't hear that. Try again, or type instead."); };
    r.onend = () => { rec.current = null; setListening(false); setHeard(""); const said = final.trim(); if (said) done.current(said); };
    rec.current = r;
    setProblem(null); setHeard(""); setListening(true);
    try { r.start(); } catch { rec.current = null; setListening(false); setProblem("We couldn't start listening. Try again, or type instead."); }
  }, []);
  return { listening, heard, problem, start, stop, clearProblem: () => setProblem(null) };
}
