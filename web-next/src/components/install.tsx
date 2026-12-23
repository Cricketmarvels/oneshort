/** Install OneShort on the home screen: the button, the step-by-step sheet, and the dismissible home card. */
import { useState, type ReactNode } from "react";

import { Sheet } from "@/components/player-bits";
import { Button, Card, Icon, Muted } from "@/components/ui";
import { installSnoozed, snoozeInstall, useInstall, type InstallWay } from "@/lib/install";

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-small font-semibold text-accent-deep">{n}</span>
      <span className="pt-1 text-body">{children}</span>
    </li>
  );
}
const Glyph = ({ name }: { name: string }) => <Icon name={name} size={20} className="mx-0.5 inline-block align-[-4px] text-accent-deep" />;

function Steps({ way }: { way: InstallWay }) {
  if (way === "ios-safari") return (
    <ol className="space-y-4">
      <Step n={1}>Tap the Share button <Glyph name="ios_share" /> at the bottom of Safari (on iPad, at the top).</Step>
      <Step n={2}>Scroll down and tap <b>Add to Home Screen</b> <Glyph name="add_box" />.</Step>
      <Step n={3}>Tap <b>Add</b>. OneShort appears on your home screen like any other app.</Step>
    </ol>
  );
  if (way === "ios-other") return (
    <ol className="space-y-4">
      <Step n={1}>Copy this page&apos;s link, then open it in <b>Safari</b>.</Step>
      <Step n={2}>Tap Share <Glyph name="ios_share" />, then <b>Add to Home Screen</b>.</Step>
    </ol>
  );
  if (way === "in-app") return (
    <ol className="space-y-4">
      <Step n={1}>You&apos;re in the app&apos;s own browser, which can&apos;t install apps. Tap the menu <Glyph name="more_vert" /> or <Glyph name="more_horiz" />.</Step>
      <Step n={2}>Choose <b>Open in Chrome</b> (Android) or <b>Open in Safari</b> (iPhone).</Step>
      <Step n={3}>Then tap <b>Install OneShort</b> again there.</Step>
    </ol>
  );
  if (way === "android-other") return (
    <ol className="space-y-4">
      <Step n={1}>Tap your browser&apos;s menu <Glyph name="more_vert" />.</Step>
      <Step n={2}>Tap <b>Install app</b> or <b>Add to Home screen</b>.</Step>
      <Step n={3}>Tip: in <b>Chrome</b> this is a single tap.</Step>
    </ol>
  );
  return (
    <ol className="space-y-4">
      <Step n={1}>In Chrome or Edge, click the install icon <Glyph name="install_desktop" /> at the right of the address bar.</Step>
      <Step n={2}>Or open the browser menu and choose <b>Install OneShort</b>.</Step>
      <Step n={3}>On a phone, open <b>oneshort.co</b> and add it to your home screen.</Step>
    </ol>
  );
}

const PERKS = ["Opens full screen, like a normal app", "One tap from your home screen", "Nothing to download from a store"];

/** Opens the browser's own install dialog where it exists, otherwise the steps for this phone. */
export function useInstallFlow() {
  const { way, prompt } = useInstall();
  const [open, setOpen] = useState(false);
  const start = () => { if (way === "prompt") void prompt(); else setOpen(true); };
  const sheet = (
    <Sheet open={open} onClose={() => setOpen(false)} title="Add OneShort to your home screen">
      <div className="space-y-5 pb-2">
        <div className="flex items-center gap-4">
          <img src="/icons/icon-192.png" alt="" className="size-16 rounded-2xl shadow-card" />
          <div><p className="text-title">Get the OneShort app</p><Muted>Free, and takes ten seconds.</Muted></div>
        </div>
        <Steps way={way} />
        <ul className="space-y-1.5 rounded-2xl bg-surface-2 p-4">
          {PERKS.map((p) => <li key={p} className="flex items-center gap-2 text-small text-ink-2"><Icon name="check_circle" size={18} className="text-ok" />{p}</li>)}
        </ul>
        <Button full size="lg" variant="secondary" onClick={() => setOpen(false)}>Got it</Button>
      </div>
    </Sheet>
  );
  return { way, start, sheet };
}

/** A plain button for the welcome screen and Me. Hidden once installed. */
export function InstallButton({ className, label = "Install the app" }: { className?: string; label?: string }) {
  const { way, start, sheet } = useInstallFlow();
  if (way === "installed") return null;
  return <><Button full variant="ghost" icon="mobile_arrow_down" className={className} onClick={start}>{label}</Button>{sheet}</>;
}

/** Home: one card until the player installs or puts it off (back after two weeks). */
export function InstallCard() {
  const { way, start, sheet } = useInstallFlow();
  const [hidden, setHidden] = useState(installSnoozed);
  if (way === "installed" || hidden) return null;
  return (
    <>
      <Card aria-label="Install OneShort" className="relative mt-4 flex items-center gap-4 p-4 pr-10">
        <img src="/icons/icon-192.png" alt="" className="size-12 shrink-0 rounded-xl shadow-card" />
        <span className="min-w-0 flex-1">
          <span className="block text-lead font-semibold">Get the app</span>
          <span className="block text-small text-ink-2">Add OneShort to your home screen.</span>
        </span>
        <Button size="sm" onClick={start}>Install</Button>
        <button type="button" aria-label="Not now" onClick={() => { snoozeInstall(); setHidden(true); }} className="absolute right-2 top-2 grid size-8 place-items-center rounded-full text-muted active:bg-surface-2"><Icon name="close" size={18} /></button>
      </Card>
      {sheet}
    </>
  );
}
