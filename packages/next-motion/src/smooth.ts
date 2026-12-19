"use client";

import type { gsap as Gsap } from "gsap";
import { configureMotion, onMotionLoaded } from "./config";
import { isMotionLoaded, loadMotion } from "./engine";
import { registerScrollSync } from "./scroll";

export type LenisOptions = {
  autoRaf?: boolean;
  allowNestedScroll?: boolean;
  stopInertiaOnNavigate?: boolean;
  virtualScroll?: () => boolean;
};

export type LenisInstance = {
  raf: (time: number) => void;
  scrollTo: (
    target: number,
    options?: { immediate?: boolean; force?: boolean },
  ) => void;
  destroy?: () => void;
};

export type LenisConstructor = new (options?: LenisOptions) => LenisInstance;

export type LenisLoader = () => Promise<{ default: LenisConstructor }>;

let lenis: LenisInstance | null = null;
let starting: Promise<LenisInstance | null> | null = null;
let loaderRef: LenisLoader | null = null;
let enabled = false;
let tickerCb: ((time: number) => void) | null = null;
let gsapRef: typeof Gsap | null = null;
let unsubScrollSync: (() => void) | null = null;

const LOCKED = new Set(["hidden", "clip"]);

const pageLocked = () =>
  LOCKED.has(getComputedStyle(document.documentElement).overflowY);

const smoothAllowed = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: no-preference)").matches;

export const smoothScroll = () => lenis;

export function syncSmooth() {
  lenis?.scrollTo(scrollY, { immediate: true, force: true });
}

export function startSmooth(
  loadLenis?: LenisLoader,
): Promise<LenisInstance | null> {
  const resolveLoader = loadLenis ?? loaderRef;
  if (!resolveLoader) return Promise.resolve(null);
  starting ??= (async () => {
    if (!smoothAllowed()) return null;
    const [{ default: Smooth }, { gsap }] = await Promise.all([
      resolveLoader(),
      loadMotion(),
    ]);
    if (!enabled && !loadLenis) return null;
    const smooth = new Smooth({
      autoRaf: false,
      allowNestedScroll: true,
      stopInertiaOnNavigate: true,
      virtualScroll: () => !pageLocked(),
    });
    const tick = (time: number) => smooth.raf(time * 1000);
    gsap.ticker.add(tick);
    gsapRef = gsap;
    tickerCb = tick;
    lenis = smooth;
    unsubScrollSync = registerScrollSync(syncSmooth);
    return smooth;
  })().catch((error: unknown) => {
    starting = null;
    throw error;
  });
  return starting;
}

export function enableSmooth(loadLenis: LenisLoader): () => void {
  loaderRef = loadLenis;
  if (enabled) return () => {};
  enabled = true;
  configureMotion({ warmOnWheel: true });
  const offLoaded = onMotionLoaded(() => {
    void startSmooth().catch(() => {});
  });
  if (isMotionLoaded()) {
    void startSmooth().catch(() => {});
  }
  const onWheel = () => {
    void loadMotion().catch(() => {});
  };
  if (typeof window !== "undefined") {
    addEventListener("wheel", onWheel, { once: true, passive: true });
  }
  return () => {
    enabled = false;
    loaderRef = null;
    configureMotion({ warmOnWheel: false });
    offLoaded();
    if (typeof window !== "undefined") {
      removeEventListener("wheel", onWheel);
    }
    unsubScrollSync?.();
    unsubScrollSync = null;
    if (gsapRef && tickerCb) {
      gsapRef.ticker.remove(tickerCb);
    }
    gsapRef = null;
    tickerCb = null;
    lenis?.destroy?.();
    lenis = null;
    starting = null;
  };
}
