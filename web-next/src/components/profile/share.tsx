/**
 * Sharing a profile. Anyone can share the link. The owner can also share a OneShort card: a picture made on this
 * device from what the profile already shows publicly (name, role, area, free day, rating with its source) and a
 * QR code back to the profile. The card never carries a phone number, email, exact location or money details, and
 * the owner sees it before it leaves.
 */
import qrcode from "qrcode-generator";
import { useEffect, useMemo, useRef, useState } from "react";

import { Sheet } from "@/components/player-bits";
import { Spinner, cx } from "@/components/ui";
import { mediaUrl } from "@/lib/api";
import { CAPTAIN_STATUS, RATING_SOURCE, longDate, needLine, profilePath, roleTitle, styleLine, type Profile, type ProfileView } from "@/lib/profile";

import { CheckIcon, DownloadIcon, LinkIcon, ShareIcon } from "./icons";
import { PrimaryButton, QuietButton } from "./parts";

type Format = "portrait" | "story" | "square";
const SIZE: Record<Format, { w: number; h: number; label: string; hint: string }> = {
  portrait: { w: 1080, h: 1350, label: "Portrait", hint: "Instagram post" },
  story: { w: 1080, h: 1920, label: "Story", hint: "Instagram or WhatsApp status" },
  square: { w: 1080, h: 1080, label: "Square", hint: "WhatsApp" },
};
const C = { bg: "#FAF8F2", card: "#FFFFFF", bronze: "#875326", deep: "#63401F", ink: "#30231C", sub: "#756B62", line: "#E8DED2", ok: "#487437", soft: "#F4ECE2" };
const SERIF = '"Cormorant Garamond", Georgia, serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

type CardText = { kicker: string; headline: string; name: string; role: string | null; style: string | null; facts: Array<{ label: string; value: string }>; url: string };

/** Only what the public profile already shows. */
function cardText(p: Profile, view: ProfileView, url: string): CardText {
  const facts: CardText["facts"] = [];
  if (view === "captain" && p.captain) {
    const c = p.captain, m = c.next_match && c.next_match.open_to_outside ? c.next_match : null, team = c.teams[0];
    if (team) facts.push({ label: "Team", value: team.team_name });
    if (m) facts.push({ label: "Next match", value: longDate(m.start_at, m.timezone) });
    if (m?.locality ?? p.user.place) facts.push({ label: "Where", value: (m?.locality ?? p.user.place)! });
    const need = m ? needLine(m) : null;
    return { kicker: "Captain", headline: need ? "One player short?" : "Find my team on OneShort.", name: p.user.full_name, role: team ? `Captain, ${team.team_name}` : "Captain", style: need ?? CAPTAIN_STATUS[c.status].label, facts, url };
  }
  const pl = p.player;
  if (p.user.place) facts.push({ label: "Plays around", value: p.user.place });
  if (pl?.availability.status === "available") facts.push({ label: "Free", value: pl.availability.label.replace(/^Available\s+/i, "").replace(/^\w/, (x) => x.toUpperCase()) });
  if (pl?.rating.overall != null && pl.rating.source) facts.push({ label: RATING_SOURCE[pl.rating.source]!.label, value: `${pl.rating.overall.toFixed(1)} / 10` });
  const free = pl?.availability.status === "available" ? pl.availability.label : null;
  const day = free?.match(/Available (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|today|tomorrow)/i)?.[1];
  return {
    kicker: "Player", headline: day ? `Available for ${/today|tomorrow/i.test(day) ? `cricket ${day.toLowerCase()}` : `${day} cricket`}.` : "Find me on OneShort.",
    name: p.user.full_name, role: pl ? roleTitle(pl) : null, style: pl ? styleLine(pl) : null, facts, url,
  };
}

async function loadImage(src: string | null): Promise<ImageBitmap | HTMLImageElement | null> {
  if (!src) return null;
  try {
    const res = await fetch(src, { credentials: "include" });
    if (!res.ok) return null;
    const blob = await res.blob();
    if ("createImageBitmap" in window) return await createImageBitmap(blob);
    return await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = URL.createObjectURL(blob); });
  } catch { return null; }
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number, size: number, font: (px: number) => string, min = 28) {
  let px = size;
  ctx.font = font(px);
  while (px > min && ctx.measureText(text).width > max) { px -= 2; ctx.font = font(px); }
  return px;
}
function clip(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}
function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, gap: number, align: "left" | "center" = "left") {
  const chars = [...text.toUpperCase()];
  const width = chars.reduce((n, ch) => n + ctx.measureText(ch).width + gap, -gap);
  let cx0 = align === "center" ? x - width / 2 : x;
  ctx.textAlign = "left";
  for (const ch of chars) { ctx.fillText(ch, cx0, y); cx0 += ctx.measureText(ch).width + gap; }
  return width;
}

/** Draws the card. Layout is measured from the canvas size, so the three formats share one drawing. */
async function drawCard(canvas: HTMLCanvasElement, f: Format, t: CardText, photo: ImageBitmap | HTMLImageElement | null) {
  const { w, h } = SIZE[f];
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  try { await Promise.all([document.fonts.load(`600 80px ${SERIF}`), document.fonts.load(`500 40px ${SERIF}`)]); } catch { /* falls back to Georgia */ }
  const serif = (wt: number) => (px: number) => `${wt} ${px}px ${SERIF}`;
  const sans = (wt: number) => (px: number) => `${wt} ${px}px ${SANS}`;

  // paper, with the fine double rule of a printed card
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = C.bronze; ctx.lineWidth = 3; rounded(ctx, 36, 36, w - 72, h - 72, 30); ctx.stroke();
  ctx.lineWidth = 1.25; ctx.globalAlpha = 0.55; rounded(ctx, 52, 52, w - 104, h - 104, 20); ctx.stroke(); ctx.globalAlpha = 1;

  const pad = 108, inner = w - pad * 2;
  const roomy = f === "story", tight = f === "square";
  let y = tight ? 128 : roomy ? 190 : 150;

  // wordmark
  ctx.fillStyle = C.ink; ctx.textBaseline = "alphabetic"; ctx.textAlign = "center";
  ctx.font = serif(600)(tight ? 58 : 66);
  const mark = "OneShort"; const mw = ctx.measureText(mark).width; const dw = ctx.measureText(".").width;
  ctx.textAlign = "left"; ctx.fillText(mark, w / 2 - (mw + dw) / 2, y); ctx.fillStyle = C.bronze; ctx.fillText(".", w / 2 - (mw + dw) / 2 + mw, y);
  y += tight ? 44 : 54;

  // portrait in a ring, on a soft disc
  const R = tight ? 150 : roomy ? 230 : 196;
  const cy = y + R + (tight ? 10 : roomy ? 50 : 22);
  ctx.fillStyle = C.soft; ctx.beginPath(); ctx.arc(w / 2, cy, R + 26, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = C.bronze; ctx.lineWidth = 2; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.arc(w / 2, cy, R + 26, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
  ctx.save(); ctx.beginPath(); ctx.arc(w / 2, cy, R, 0, Math.PI * 2); ctx.clip();
  if (photo) {
    const iw = photo.width, ih = photo.height, s = Math.max((R * 2) / iw, (R * 2) / ih);
    ctx.drawImage(photo, w / 2 - (iw * s) / 2, cy - (ih * s) / 2, iw * s, ih * s);
  } else {
    ctx.fillStyle = "#EADDCB"; ctx.fillRect(w / 2 - R, cy - R, R * 2, R * 2);
    ctx.fillStyle = C.deep; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = serif(600)(R * 0.82);
    ctx.fillText(t.name.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]?.toUpperCase()).join("") || "?", w / 2, cy + R * 0.04);
    ctx.textBaseline = "alphabetic";
  }
  ctx.restore();
  ctx.strokeStyle = C.bg; ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(w / 2, cy, R, 0, Math.PI * 2); ctx.stroke();
  y = cy + R + 26 + (tight ? 56 : roomy ? 96 : 74);

  // kicker between two short rules
  ctx.fillStyle = C.bronze; ctx.font = sans(600)(tight ? 24 : 27);
  const kw = spaced(ctx, t.kicker, w / 2, y, 7, "center");
  ctx.strokeStyle = C.bronze; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.6;
  ctx.beginPath(); ctx.moveTo(w / 2 - kw / 2 - 150, y - 9); ctx.lineTo(w / 2 - kw / 2 - 28, y - 9); ctx.moveTo(w / 2 + kw / 2 + 28, y - 9); ctx.lineTo(w / 2 + kw / 2 + 150, y - 9); ctx.stroke(); ctx.globalAlpha = 1;
  y += tight ? 78 : 96;

  // name
  ctx.fillStyle = C.ink; ctx.textAlign = "center";
  const npx = fit(ctx, t.name, inner, tight ? 88 : 104, serif(600), 52);
  ctx.fillText(clip(ctx, t.name, inner), w / 2, y);
  y += Math.round(npx * 0.2) + (tight ? 42 : 54);

  // role and style
  if (t.role) { ctx.fillStyle = C.ink; ctx.font = sans(600)(tight ? 34 : 38); ctx.fillText(clip(ctx, t.role, inner), w / 2, y); y += tight ? 44 : 52; }
  if (t.style) { ctx.fillStyle = C.sub; ctx.font = sans(400)(tight ? 29 : 32); ctx.fillText(clip(ctx, t.style, inner), w / 2, y); y += tight ? 40 : 48; }

  // bottom block: the link and its QR code, anchored to the foot of the card
  const qrSize = tight ? 150 : 178, footY = h - (tight ? 118 : roomy ? 190 : 140) - qrSize;
  const qr = qrcode(0, "M"); qr.addData(t.url); qr.make();
  const n = qr.getModuleCount(), cell = qrSize / n, qx = w - pad - qrSize, qy = footY;
  ctx.fillStyle = C.card; rounded(ctx, qx - 18, qy - 18, qrSize + 36, qrSize + 36, 18); ctx.fill();
  ctx.strokeStyle = C.line; ctx.lineWidth = 2; rounded(ctx, qx - 18, qy - 18, qrSize + 36, qrSize + 36, 18); ctx.stroke();
  ctx.fillStyle = C.ink;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect(qx + c * cell, qy + r * cell, Math.ceil(cell), Math.ceil(cell));
  const textMax = inner - qrSize - 70;
  ctx.textAlign = "left"; ctx.fillStyle = C.ink;
  const hpx = fit(ctx, t.headline, textMax, tight ? 52 : 60, serif(600), 36);
  ctx.fillText(t.headline, pad, footY + hpx * 0.86);
  ctx.fillStyle = C.sub; ctx.font = sans(400)(tight ? 26 : 29);
  ctx.fillText("Scan, or open", pad, footY + hpx * 0.86 + (tight ? 50 : 58));
  ctx.fillStyle = C.deep; ctx.font = sans(600)(tight ? 26 : 29);
  ctx.fillText(clip(ctx, t.url.replace(/^https?:\/\//, ""), textMax), pad, footY + hpx * 0.86 + (tight ? 88 : 100));

  // facts, in the space that is left (dropped on the square card if they do not fit)
  const factsTop = y + (tight ? 4 : 22), room = footY - 46 - factsTop;
  const rowH = tight ? 60 : 72, show = t.facts.slice(0, Math.max(0, Math.floor(room / rowH)));
  if (show.length) {
    const start = factsTop + Math.max(0, (room - show.length * rowH) / 2);
    ctx.strokeStyle = C.line; ctx.lineWidth = 2;
    show.forEach((fact, i) => {
      const ry = start + i * rowH;
      ctx.beginPath(); ctx.moveTo(pad, ry); ctx.lineTo(w - pad, ry); ctx.stroke();
      ctx.textAlign = "left"; ctx.fillStyle = C.sub; ctx.font = sans(500)(tight ? 23 : 25); spaced(ctx, fact.label, pad, ry + rowH * 0.62, 3);
      ctx.textAlign = "right"; ctx.fillStyle = C.ink; ctx.font = sans(600)(tight ? 30 : 33);
      ctx.fillText(clip(ctx, fact.value, inner * 0.6), w - pad, ry + rowH * 0.64);
    });
    ctx.beginPath(); ctx.moveTo(pad, start + show.length * rowH); ctx.lineTo(w - pad, start + show.length * rowH); ctx.stroke();
  }

  // tagline in the border
  ctx.textAlign = "center"; ctx.fillStyle = C.bronze; ctx.font = sans(600)(19);
  spaced(ctx, "Last-minute player discovery · Seamless match management", w / 2, h - (tight ? 70 : 78), 3.5, "center");
}

export default function ShareSheet({ open, onClose, p, view }: { open: boolean; onClose: () => void; p: Profile; view: ProfileView }) {
  const url = `${window.location.origin}${profilePath(p.user.id, view)}`;
  const text = useMemo(() => cardText(p, view, url), [p, view, url]);
  const [format, setFormat] = useState<Format>("portrait");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const card = p.is_self; // only the owner makes a card of themselves

  useEffect(() => {
    if (!open || !card) return;
    let live = true, made: string | null = null;
    setBlob(null); setFailed(false);
    void (async () => {
      try {
        const el = canvas.current ?? (canvas.current = document.createElement("canvas"));
        await drawCard(el, format, text, await loadImage(mediaUrl(p.user.profile_image)));
        const b = await new Promise<Blob | null>((ok) => el.toBlob(ok, "image/png"));
        if (!live) return;
        if (!b) { setFailed(true); return; }
        made = URL.createObjectURL(b); setBlob(b); setPreview(made);
      } catch { if (live) setFailed(true); }
    })();
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [open, card, format, text, p.user.profile_image]);

  const fileName = `oneshort-${p.user.full_name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "card"}-${format}.png`;
  const file = blob ? new File([blob], fileName, { type: "image/png" }) : null;
  const canShareFile = !!file && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
  const shareCard = async () => { if (file) { try { await navigator.share({ files: [file], title: "OneShort", text: `${text.headline} ${url}` }); } catch { /* closed */ } } };
  const download = () => { if (!preview) return; const a = document.createElement("a"); a.href = preview; a.download = fileName; a.click(); };
  const shareLink = async () => {
    if (typeof navigator.share === "function") { try { await navigator.share({ title: `${p.user.full_name} on OneShort`, url }); return; } catch { /* closed: fall through to copy */ } }
    await copy();
  };
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 2500); } catch { /* blocked */ } };
  const { w, h } = SIZE[format];

  return (
    <Sheet open={open} onClose={onClose} title={card ? "Share your card" : "Share profile"}>
      <div className="profile font-ui">
        {card ? (
          <>
            <div role="radiogroup" aria-label="Card shape" className="flex gap-2">
              {(Object.keys(SIZE) as Format[]).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={format === k} onClick={() => setFormat(k)}
                  className={cx("p-press min-h-12 flex-1 rounded-xl px-2 py-1.5 text-center", format === k ? "bg-accent text-on-accent" : "bg-surface-2 text-ink")}>
                  <span className="block text-[0.9375rem] font-semibold">{SIZE[k].label}</span>
                  <span className={cx("block text-[0.6875rem]", format === k ? "text-on-accent/85" : "text-ink-2")}>{SIZE[k].hint}</span>
                </button>
              ))}
            </div>
            <div className="mt-4 grid place-items-center rounded-2xl bg-surface-2 p-4">
              <div className="relative w-full overflow-hidden rounded-xl shadow-[0_14px_34px_-18px_rgb(48_35_28/0.55)]" style={{ aspectRatio: `${w} / ${h}`, maxWidth: format === "story" ? 220 : format === "portrait" ? 280 : 300 }}>
                {preview && !failed ? <img src={preview} alt={`Your OneShort card: ${text.name}${text.role ? `, ${text.role}` : ""}. ${text.headline}`} className="size-full" /> : null}
                {!blob && !failed ? <span className="absolute inset-0 grid place-items-center bg-bg/70 text-accent"><Spinner /></span> : null}
                {failed ? <span className="absolute inset-0 grid place-items-center bg-bg p-4 text-center text-[0.875rem] text-ink-2">The card couldn't be made on this phone. You can still share the link.</span> : null}
              </div>
            </div>
            <p className="mt-3 text-center text-[0.8125rem] text-ink-2">Shows your name, role, area and free day. Never your number, email or exact location.</p>
            <div className="mt-4 space-y-2.5">
              {canShareFile ? <PrimaryButton icon={<ShareIcon size={20} />} onClick={() => void shareCard()}>Share card</PrimaryButton>
                : <PrimaryButton icon={<DownloadIcon size={20} />} disabled={!blob} onClick={download}>Save card</PrimaryButton>}
              {canShareFile ? <QuietButton icon={<DownloadIcon size={19} />} onClick={download}>Save to this phone</QuietButton> : null}
              <QuietButton icon={copied ? <CheckIcon size={19} /> : <LinkIcon size={19} />} onClick={() => void copy()}>{copied ? "Link copied" : "Copy profile link"}</QuietButton>
            </div>
          </>
        ) : (
          <>
            <p className="text-[0.9375rem] text-ink-2">Send {p.user.full_name.split(" ")[0]}'s profile to a teammate. They need a OneShort account to open it.</p>
            <div className="mt-4 space-y-2.5">
              <PrimaryButton icon={<ShareIcon size={20} />} onClick={() => void shareLink()}>Share link</PrimaryButton>
              <QuietButton icon={copied ? <CheckIcon size={19} /> : <LinkIcon size={19} />} onClick={() => void copy()}>{copied ? "Link copied" : "Copy link"}</QuietButton>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
