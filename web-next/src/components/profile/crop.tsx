/**
 * Choose how a photograph sits in its frame before it is uploaded: drag to move, slider (or pinch) to zoom. The
 * crop happens on this device and only the framed part is sent; the server then re-encodes it and strips metadata.
 */
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";

import { Sheet } from "@/components/player-bits";
import { cx } from "@/components/ui";

import { PrimaryButton, QuietButton } from "./parts";

export type CropShape = "avatar" | "cover";
const SHAPE: Record<CropShape, { ratio: number; out: [number, number]; title: string; hint: string }> = {
  avatar: { ratio: 1, out: [800, 800], title: "Profile photograph", hint: "A clear photograph of your face works best." },
  cover: { ratio: 390 / 210, out: [1600, 862], title: "Cover photograph", hint: "Your team, your ground or you in action." },
};
const MAX_BYTES = 12 * 1024 * 1024;

export function CropSheet({ file, shape, onClose, onDone, busy, error }: { file: File | null; shape: CropShape; onClose: () => void; onDone: (cropped: File) => void; busy?: boolean; error?: string | null }) {
  const cfg = SHAPE[shape];
  const frame = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 }); // offset of the image centre from the frame centre, in frame widths
  const drag = useRef<{ id: number; x: number; y: number; px: number; py: number } | null>(null);
  const pinch = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStart = useRef<{ d: number; z: number } | null>(null);

  useEffect(() => {
    setImg(null); setBad(null); setZoom(1); setPos({ x: 0, y: 0 });
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { setBad("Choose a JPEG, PNG or WebP photograph."); return; }
    if (file.size > MAX_BYTES) { setBad("That photograph is too large. Choose one under 12 MB."); return; }
    const url = URL.createObjectURL(file);
    const el = new Image();
    el.onload = () => setImg(el);
    el.onerror = () => setBad("That photograph couldn't be opened. Try another one.");
    el.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // the image always covers the frame: base scale fits the shorter side, zoom multiplies it
  const wRel = img ? (img.naturalWidth / img.naturalHeight >= cfg.ratio ? (img.naturalWidth / img.naturalHeight) / cfg.ratio : 1) : 1;
  const hRel = img ? wRel * (img.naturalHeight / img.naturalWidth) * cfg.ratio : 1; // image height in frame heights
  const clamp = (p: { x: number; y: number }, z: number) => {
    const mx = Math.max(0, (wRel * z - 1) / 2), my = Math.max(0, (hRel * z - 1) / 2);
    return { x: Math.min(mx, Math.max(-mx, p.x)), y: Math.min(my, Math.max(-my, p.y)) };
  };
  const setZoomClamped = (z: number) => { const nz = Math.min(4, Math.max(1, z)); setZoom(nz); setPos((p) => clamp(p, nz)); };

  const down = (e: RPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pinch.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current.size === 2) {
      const [a, b] = [...pinch.current.values()];
      pinchStart.current = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), z: zoom }; drag.current = null;
    } else drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    if (!pinch.current.has(e.pointerId)) return;
    pinch.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const box = frame.current?.getBoundingClientRect();
    if (!box) return;
    if (pinch.current.size === 2 && pinchStart.current) {
      const [a, b] = [...pinch.current.values()];
      setZoomClamped(pinchStart.current.z * (Math.hypot(a!.x - b!.x, a!.y - b!.y) / (pinchStart.current.d || 1)));
    } else if (drag.current?.id === e.pointerId) {
      const d = drag.current;
      setPos(clamp({ x: d.px + (e.clientX - d.x) / box.width, y: d.py + (e.clientY - d.y) / box.height }, zoom));
    }
  };
  const up = (e: RPointerEvent<HTMLDivElement>) => { pinch.current.delete(e.pointerId); pinchStart.current = null; if (drag.current?.id === e.pointerId) drag.current = null; };
  const key = (e: React.KeyboardEvent) => {
    const step = 0.03;
    const d: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (d[e.key]) { e.preventDefault(); setPos((p) => clamp({ x: p.x + d[e.key]![0], y: p.y + d[e.key]![1] }, zoom)); }
    if (e.key === "+" || e.key === "=") setZoomClamped(zoom + 0.1);
    if (e.key === "-") setZoomClamped(zoom - 0.1);
  };

  const use = () => {
    if (!img || !file) return;
    const [ow, oh] = cfg.out;
    const canvas = document.createElement("canvas"); canvas.width = ow; canvas.height = oh;
    const ctx = canvas.getContext("2d");
    if (!ctx) { setBad("This phone couldn't prepare the photograph."); return; }
    ctx.imageSmoothingQuality = "high";
    const dw = wRel * zoom * ow, dh = hRel * zoom * oh;
    ctx.fillStyle = "#faf8f2"; ctx.fillRect(0, 0, ow, oh);
    ctx.drawImage(img, ow / 2 + pos.x * ow - dw / 2, oh / 2 + pos.y * oh - dh / 2, dw, dh);
    canvas.toBlob((b) => { if (b) onDone(new File([b], `${shape}.jpg`, { type: "image/jpeg" })); else setBad("This phone couldn't prepare the photograph."); }, "image/jpeg", 0.9);
  };

  return (
    <Sheet open={!!file} onClose={busy ? () => undefined : onClose} title={cfg.title}>
      <div className="profile font-ui">
        {bad ? <p role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-[0.9375rem] text-bad">{bad}</p> : (
          <>
            <div ref={frame} role="application" tabIndex={0} aria-label="Photograph position. Drag or use the arrow keys to move it."
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
              className={cx("relative mx-auto w-full touch-none select-none overflow-hidden bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]", shape === "avatar" ? "max-w-[260px] rounded-full" : "rounded-2xl")} style={{ aspectRatio: String(cfg.ratio), cursor: "grab" }}>
              {img ? <img src={img.src} alt="" draggable={false} className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
                style={{ width: `${wRel * zoom * 100}%`, height: `${hRel * zoom * 100}%`, transform: `translate(calc(-50% + ${(pos.x / (wRel * zoom)) * 100}%), calc(-50% + ${(pos.y / (hRel * zoom)) * 100}%))` }} /> : <span className="skeleton absolute inset-0 !rounded-none" />}
            </div>
            <label className="mt-5 flex items-center gap-3 text-[0.875rem] text-ink-2">
              <span className="shrink-0">Zoom</span>
              <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => setZoomClamped(Number(e.target.value))} className="h-11 flex-1 accent-[var(--accent)]" aria-label="Zoom" disabled={!img} />
            </label>
            <p className="mt-1 text-[0.8125rem] text-ink-2">{cfg.hint} Drag the photograph to position it.</p>
          </>
        )}
        {error ? <p role="alert" className="mt-3 rounded-2xl bg-bad-soft px-4 py-3 text-[0.875rem] text-bad">{error}</p> : null}
        <div className="mt-5 space-y-2.5">
          {bad ? null : <PrimaryButton loading={busy} disabled={!img} onClick={use}>Use this photograph</PrimaryButton>}
          <QuietButton onClick={busy ? undefined : onClose}>{bad ? "Close" : "Cancel"}</QuietButton>
        </div>
      </div>
    </Sheet>
  );
}
