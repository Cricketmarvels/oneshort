/**
 * Number roll (motion trial, effect 4). A squad count whose digits roll when the real number changes: 9 → 10 →
 * 11. Digits line up by place value (units under units) and only a digit that changed, or was added, moves;
 * the rest of the line ("of 11 joined") is plain text and does not move. Up for more, down for fewer.
 *
 * The number on the page is always one ordinary piece of text, the final value, so it is read out once and
 * correctly ("11", never "1 1"). The moving digits are a decoration drawn over it for the 200 ms of the roll,
 * hidden from assistive technology and painted from attributes, so they add nothing to the page's text.
 *
 * It never rolls when first shown, and a refresh that brings the same number changes nothing. A new number in
 * the middle of a roll starts again from the number last shown. Fee amounts never use this.
 */
import { useState } from "react";

import { useFx } from "@/lib/motion-trial";

export function Roll({ value }: { value: number }) {
  const on = useFx("roll");
  const [s, setS] = useState({ cur: value, prev: value, n: 0 });
  if (value !== s.cur) setS({ cur: value, prev: s.cur, n: s.n + 1 });   // while rendering: the new number is on screen in the same frame
  if (!on || !Number.isFinite(value) || value < 0 || !Number.isInteger(value)) return <>{value}</>;
  const now = String(s.cur), was = String(s.prev);
  const dir = s.cur > s.prev ? "up" : "down";
  const rolled = s.n > 0;
  return (
    <span className="fx-roll" data-roll={s.cur}>
      {rolled ? (
        <span key={`d${s.n}`} className="fx-roll-digits" aria-hidden="true">
          {[...now].map((d, i) => {
            const place = now.length - 1 - i;                      // 0 = units
            const old = was[was.length - 1 - place] ?? "";          // the digit that stood in this place before ("" = a new place)
            const moved = old !== d;
            return <span key={place} className="fx-digit" data-d={d} data-prev={moved ? old : undefined} data-dir={moved ? dir : undefined} />;
          })}
        </span>
      ) : null}
      <span key={`t${s.n}`} className="fx-roll-text" data-rolled={rolled ? "" : undefined}>{now}</span>
    </span>
  );
}
