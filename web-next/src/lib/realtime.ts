/** One WebSocket to the API per session; screens subscribe to named events. Reconnects with backoff. */
import { useEffect } from "react";

import { API_URL } from "./api";
import { tokens } from "./tokens";

type Handler = (payload: unknown) => void;
const handlers = new Map<string, Set<Handler>>();
let ws: WebSocket | null = null;
let timer: number | undefined;
let attempt = 0;

function url() {
  const base = API_URL.startsWith("http") ? API_URL.replace(/^http/, "ws") : `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${API_URL}`;
  return `${base}/ws?token=${encodeURIComponent(tokens.access ?? "")}`;
}

function connect() {
  if (!tokens.access || (ws && ws.readyState <= WebSocket.OPEN)) return;
  ws = new WebSocket(url());
  ws.onopen = () => { attempt = 0; timer = window.setInterval(() => ws?.send("ping"), 25_000); };
  ws.onmessage = (e) => {
    try { const m = JSON.parse(e.data) as { event: string; payload: unknown }; handlers.get(m.event)?.forEach((h) => h(m.payload)); handlers.get("*")?.forEach((h) => h(m)); } catch { /* ignore */ }
  };
  ws.onclose = () => { window.clearInterval(timer); ws = null; if (handlers.size) window.setTimeout(connect, Math.min(30_000, 1000 * 2 ** attempt++)); };
  ws.onerror = () => ws?.close();
}

export function useRealtime(event: string, handler: Handler) {
  useEffect(() => {
    const set = handlers.get(event) ?? new Set<Handler>();
    set.add(handler); handlers.set(event, set); connect();
    return () => { set.delete(handler); if (!set.size) handlers.delete(event); if (!handlers.size) { ws?.close(); ws = null; } };
  }, [event, handler]);
}
