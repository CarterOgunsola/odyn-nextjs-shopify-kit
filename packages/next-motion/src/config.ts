import type { gsap as Gsap } from "gsap";
import type { Played } from "./page";
import type { Rule, Transition } from "./transitions";

export type GsapModule = {
  gsap: typeof Gsap;
};

export type RevealHook = {
  roots: (page: HTMLElement | null) => HTMLElement[];
  hasUnits: (roots: HTMLElement[]) => boolean;
  start: (
    gsap: typeof Gsap | null,
    roots: HTMLElement[],
    options: { delay: number; instant: boolean },
  ) => Played;
  catchUp: (page: HTMLElement | null) => void;
};

export type MotionCaps = {
  holds: number;
  fonts: number;
  pictures: number;
};

export type MotionConfig = {
  transitions: readonly Transition[];
  rules: readonly Rule[];
  defaultTransition: Transition | string | null;
  isPageRoute: (pathname: string) => boolean;
  backdropColor: string | null;
  shadeColor: string | null;
  barColor: string | null;
  loadGsap: (() => Promise<GsapModule>) | null;
  reveal: RevealHook | null;
  caps: MotionCaps;
  safetyMs: number;
  warmOnWheel: boolean;
  onMotionLoaded: readonly (() => void)[];
};

export type MotionConfigInput = {
  transitions?: readonly Transition[];
  rules?: readonly Rule[];
  defaultTransition?: Transition | string | null;
  isPageRoute?: (pathname: string) => boolean;
  backdropColor?: string | null;
  shadeColor?: string | null;
  barColor?: string | null;
  loadGsap?: (() => Promise<GsapModule>) | null;
  reveal?: RevealHook | null;
  caps?: Partial<MotionCaps>;
  safetyMs?: number;
  warmOnWheel?: boolean;
};

export const DEFAULT_CAPS: MotionCaps = {
  holds: 4000,
  fonts: 1000,
  pictures: 1200,
};

export const DEFAULT_SAFETY_MS = 15000;

const FILE_EXT = /\/[^/]+\.[a-z0-9]{1,8}$/i;

export function defaultIsPageRoute(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path.startsWith("/_next/") || path === "/_next") return false;
  if (path.startsWith("/api/") || path === "/api") return false;
  if (FILE_EXT.test(path)) return false;
  return true;
}

function createDefaultConfig(): MotionConfig {
  return {
    transitions: [],
    rules: [],
    defaultTransition: null,
    isPageRoute: defaultIsPageRoute,
    backdropColor: null,
    shadeColor: null,
    barColor: null,
    loadGsap: null,
    reveal: null,
    caps: { ...DEFAULT_CAPS },
    safetyMs: DEFAULT_SAFETY_MS,
    warmOnWheel: false,
    onMotionLoaded: [],
  };
}

let currentConfig: MotionConfig = createDefaultConfig();
const loadCallbacks = new Set<() => void>();

export function motionConfig(): MotionConfig {
  return currentConfig;
}

export function configureMotion(input: MotionConfigInput): MotionConfig {
  currentConfig = {
    ...currentConfig,
    ...(input.transitions !== undefined
      ? { transitions: input.transitions }
      : {}),
    ...(input.rules !== undefined ? { rules: input.rules } : {}),
    ...(input.defaultTransition !== undefined
      ? { defaultTransition: input.defaultTransition }
      : {}),
    ...(input.isPageRoute !== undefined
      ? { isPageRoute: input.isPageRoute }
      : {}),
    ...(input.backdropColor !== undefined
      ? { backdropColor: input.backdropColor }
      : {}),
    ...(input.shadeColor !== undefined ? { shadeColor: input.shadeColor } : {}),
    ...(input.barColor !== undefined ? { barColor: input.barColor } : {}),
    ...(input.loadGsap !== undefined ? { loadGsap: input.loadGsap } : {}),
    ...(input.reveal !== undefined ? { reveal: input.reveal } : {}),
    ...(input.caps !== undefined
      ? { caps: { ...currentConfig.caps, ...input.caps } }
      : {}),
    ...(input.safetyMs !== undefined ? { safetyMs: input.safetyMs } : {}),
    ...(input.warmOnWheel !== undefined
      ? { warmOnWheel: input.warmOnWheel }
      : {}),
    onMotionLoaded: [...loadCallbacks],
  };
  return currentConfig;
}

export function onMotionLoaded(listener: () => void): () => void {
  loadCallbacks.add(listener);
  currentConfig = { ...currentConfig, onMotionLoaded: [...loadCallbacks] };
  return () => {
    loadCallbacks.delete(listener);
    currentConfig = { ...currentConfig, onMotionLoaded: [...loadCallbacks] };
  };
}

export function resetMotionConfig(): MotionConfig {
  loadCallbacks.clear();
  currentConfig = createDefaultConfig();
  return currentConfig;
}
