/**
 * The microphone for Find players. Spoken words are put where typed words go and are read by the same rules;
 * speaking never sends an invitation or starts a search. Drawn only where the browser can listen.
 */
import { useState } from "react";

import { cx } from "@/components/ui";
import { saveSpeechLang, savedSpeechLang, speechSupported, useDictation, type SpeechLang } from "@/lib/speech";

type P = { size?: number; className?: string };
export const MicIcon = ({ size = 22, className }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
    <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7" />
  </svg>
);
export const WhatsAppIcon = ({ size = 18, className }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
    <path d="M3.5 20.5 4.800 16A8.5 8.5 0 1 1 8 19.2l-4.5 1.3Z" /><path d="M9 8.5c0 3.3 2.700 6 6 6l1.3-1.3-2-1-.9.8a4 4 0 0 1-2-2l.8-.9-1-2L9 8.5Z" />
  </svg>
);

/** What `useVoice` gives a screen: a microphone button and the line that goes under the field. */
export function useVoice(onWords: (text: string) => void) {
  const can = speechSupported();
  const [lang, setLang] = useState<SpeechLang>(savedSpeechLang);
  const d = useDictation(onWords);
  const pick = (l: SpeechLang) => { setLang(l); saveSpeechLang(l); };
  const button = (className?: string) => !can ? null : (
    <button type="button" aria-label={d.listening ? "Stop listening" : "Speak instead of typing"} aria-pressed={d.listening} onClick={() => (d.listening ? d.stop() : d.start(lang))}
      className={cx("grid size-10 place-items-center rounded-full transition-colors motion-reduce:transition-none", d.listening ? "bg-[#b42318] text-white" : "text-[var(--d-action)]", className)}>
      <MicIcon size={22} />
    </button>
  );
  const status = !can ? null : d.listening ? (
    <p role="status" className="text-[0.9375rem] leading-snug text-[var(--d-ink)]">
      <span className="font-semibold text-[#b42318]">Listening…</span> {d.heard ? `“${d.heard}”` : lang === "hi-IN" ? "हिंदी में बोलिए. Tap the microphone when you finish." : "Speak now. Tap the microphone when you finish."}
    </p>
  ) : d.problem ? (
    <p role="alert" className="rounded-[12px] bg-[#fff0c8] px-3.5 py-2.5 text-[0.9375rem] leading-snug text-[#895511]">{d.problem}</p>
  ) : null;
  const language = !can ? null : (
    <div role="radiogroup" aria-label="Language you will speak" className="inline-flex shrink-0 rounded-full border border-[var(--d-line)] bg-white p-0.5 text-[0.8125rem] font-semibold">
      {([["en-IN", "English"], ["hi-IN", "हिंदी"]] as const).map(([l, name]) => (
        <button key={l} type="button" role="radio" aria-checked={lang === l} disabled={d.listening} onClick={() => pick(l)} className={cx("h-8 rounded-full px-3", lang === l ? "bg-[var(--d-green)] text-white" : "text-[var(--d-ink-2)]")}>{name}</button>
      ))}
    </div>
  );
  return { can, listening: d.listening, button, status, language, lang };
}
