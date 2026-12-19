"use client";

import type { gsap as GsapType } from "gsap";
import { configureMotion, type RevealHook } from "./config";
import { EASE } from "./ease";
import { isShown } from "./page";

type Gsap = typeof GsapType;
type Timeline = ReturnType<Gsap["timeline"]>;

export type RevealConfig = {
  textDuration: number;
  textEase: string;
  ruleDuration: number;
  ruleEase: string;
  unitEach: number;
  unitSpread: number;
  innerSpread: number;
  innerMost: number;
  innerLeast: number;
  scrollMargin: number;
  scrollQueue: number;
};

const DEFAULT_REVEAL: RevealConfig = {
  textDuration: 0.75,
  textEase: EASE.arrive,
  ruleDuration: 0.75,
  ruleEase: EASE.move,
  unitEach: 0.08,
  unitSpread: 0.45,
  innerSpread: 0.25,
  innerMost: 0.08,
  innerLeast: 0.04,
  scrollMargin: 48,
  scrollQueue: 0.3,
};

let revealConfig: RevealConfig = { ...DEFAULT_REVEAL };

export function configureReveal(partial: Partial<RevealConfig>): RevealConfig {
  revealConfig = { ...revealConfig, ...partial };
  return revealConfig;
}

export function enableReveal(partial?: Partial<RevealConfig>): RevealHook {
  if (partial) configureReveal(partial);
  const hook: RevealHook = {
    roots: revealRoots,
    hasUnits,
    start: startReveal,
    catchUp: catchUpReveal,
  };
  configureMotion({ reveal: hook });
  return hook;
}

export function unitGap(count: number, each: number, spread: number) {
  return count > 1 ? Math.min(each, spread / (count - 1)) : 0;
}

export function innerGap(
  count: number,
  spread: number,
  most: number,
  least: number,
) {
  return count > 1 ? Math.min(most, Math.max(least, spread / count)) : 0;
}

export function queueStart(cursor: number, now: number, most: number) {
  return Math.min(Math.max(cursor, now), now + most);
}

export type PlacedWord = { text: string; top: number };

export function groupLines(words: PlacedWord[]): string[] {
  const lines: string[][] = [];
  let top: number | null = null;
  for (const word of words) {
    if (top === null || Math.abs(word.top - top) > 1) {
      lines.push([]);
      top = word.top;
    }
    lines[lines.length - 1].push(word.text);
  }
  return lines.map((line) => line.join(" "));
}

const UNIT = "[data-reveal]";
const MOVER = "[data-reveal-mover]";
const RULE = "[data-reveal-rule]";
const MASK_REACH_EM = 0.25;
const HYDRATION_WAIT_MS = 2000;
const REACT_FIBER = "__reactFiber$";

const playing = new WeakMap<HTMLElement, Timeline>();
const seenKeys = new Set<string>();

let sessionId = 0;
let session: { roots: HTMLElement[]; dispose: () => void } | null = null;

export function revealRoots(page: HTMLElement | null): HTMLElement[] {
  const footers = document.querySelectorAll<HTMLElement>(
    "main ~ footer:not([data-ghost])",
  );
  return [page, ...footers].filter(
    (root): root is HTMLElement => !!root && isShown(root),
  );
}

export function catchUpReveal(page: HTMLElement | null) {
  const roots = revealRoots(page);
  const covered =
    roots.length > 0 && roots.every((root) => session?.roots.includes(root));
  if (!covered && hasUnits(roots)) {
    startReveal(null, roots, { delay: 0, instant: true });
  }
}

export function hasUnits(roots: HTMLElement[]) {
  return roots.some((root) => !!root.querySelector(UNIT));
}

export function startReveal(
  gsap: Gsap | null,
  roots: HTMLElement[],
  { delay, instant }: { delay: number; instant: boolean },
) {
  session?.dispose();
  session = null;
  const activeSession = ++sessionId;
  seenKeys.clear();
  const units = unitsIn(roots);
  for (const unit of units) reset(unit);
  showStray(roots, activeSession);
  if (instant || !gsap) {
    for (const unit of units) show(unit, activeSession);
    const late = watchLate(roots, (unit) => show(unit, activeSession));
    session = {
      roots,
      dispose: () => {
        sessionId++;
        late.dispose();
      },
    };
    return null;
  }
  const cfg = revealConfig;
  const entry: HTMLElement[] = [];
  const below: HTMLElement[] = [];
  for (const unit of units) {
    const place = placeOf(unit);
    if (place === "away") show(unit, activeSession);
    else if (place === "below") below.push(unit);
    else entry.push(unit);
  }
  const gap = unitGap(entry.length, cfg.unitEach, cfg.unitSpread);
  const batch = entry.length ? gsap.timeline() : null;
  if (batch && entry.some((unit) => !hydrated(unit))) {
    const longest = Math.max(cfg.textDuration, cfg.ruleDuration);
    const last = delay + (entry.length - 1) * gap;
    batch.set({}, {}, last + cfg.innerSpread + longest);
  }
  for (const [index, unit] of entry.entries()) {
    play(gsap, unit, delay + index * gap, activeSession, batch);
  }
  let cursor = gsap.ticker.time + delay + entry.length * gap;
  const queue = (arrived: HTMLElement[]) => {
    const now = gsap.ticker.time;
    for (const unit of inDocumentOrder(arrived)) {
      const start = queueStart(cursor, now, cfg.scrollQueue);
      play(gsap, unit, start - now, activeSession);
      cursor = start + cfg.unitEach;
    }
  };
  const waiting = new Set<HTMLElement>();
  const arrive = (arrived: HTMLElement[]) => {
    for (const unit of arrived) {
      scroll.unobserve(unit);
      waiting.delete(unit);
    }
    queue(arrived.filter((unit) => !unit.hasAttribute("data-revealed")));
  };
  const scroll = new IntersectionObserver(
    (entries) =>
      arrive(
        entries
          .filter((entry) => entry.isIntersecting)
          .map((entry) => entry.target as HTMLElement),
      ),
    { rootMargin: `0px 0px -${cfg.scrollMargin}px 0px` },
  );
  const watch = (unit: HTMLElement) => {
    waiting.add(unit);
    scroll.observe(unit);
  };
  for (const unit of below) watch(unit);
  let rafId = 0;
  const atBottom = () => {
    rafId = 0;
    const page = document.documentElement;
    if (scrollY + innerHeight < page.scrollHeight - 2) return;
    arrive([...waiting].filter((unit) => placeOf(unit) === "now"));
  };
  const onScroll = () => {
    rafId ||= requestAnimationFrame(atBottom);
  };
  addEventListener("scroll", onScroll, { passive: true });
  const late = watchLate(roots, (unit) => {
    const place = placeOf(unit);
    if (place === "away" || seenKey(unit)) show(unit, activeSession);
    else if (place === "below") watch(unit);
    else queue([unit]);
  });
  session = {
    roots,
    dispose: () => {
      sessionId++;
      scroll.disconnect();
      removeEventListener("scroll", onScroll);
      cancelAnimationFrame(rafId);
      late.dispose();
    },
  };
  return batch;
}

function placeOf(unit: HTMLElement): "away" | "below" | "now" {
  if (!isShown(unit)) return "away";
  const box = unit.getBoundingClientRect();
  if (box.bottom <= 0) return "away";
  return box.top >= innerHeight ? "below" : "now";
}

function seenKey(unit: HTMLElement) {
  const key = unit.dataset.revealKey;
  return !!key && seenKeys.has(key);
}

function play(
  gsap: Gsap,
  unit: HTMLElement,
  delay: number,
  activeSession: number,
  batch: Timeline | null = null,
) {
  const due = gsap.ticker.time + delay;
  whenHydrated(unit, activeSession, () => {
    const left = Math.max(0, due - gsap.ticker.time);
    if (!batch || batch.progress() >= 1) {
      playNow(gsap, unit, left, activeSession);
      return;
    }
    const timeline = playNow(gsap, unit, 0, activeSession);
    if (timeline) batch.add(timeline, batch.time() + left);
  });
}

function playNow(
  gsap: Gsap,
  unit: HTMLElement,
  delay: number,
  activeSession: number,
): Timeline | null {
  if (unit.dataset.revealKey) seenKeys.add(unit.dataset.revealKey);
  const movers = inReadingOrder(piecesOf(unit, MOVER).filter(isShown));
  const rules = piecesOf(unit, RULE).filter(isShown);
  if (!movers.length && !rules.length) {
    show(unit, activeSession);
    return null;
  }
  const cfg = revealConfig;
  unit.dataset.revealed = "moving";
  const masks = movers.flatMap((mover) =>
    mover.parentElement ? [mover.parentElement] : [],
  );
  for (const mask of masks) {
    mask.style.clipPath = `inset(-${MASK_REACH_EM}em -100vw)`;
  }
  const timeline = gsap.timeline({
    delay: Math.max(0, delay),
    onComplete: () => settle(unit),
  });
  const gap =
    unit.dataset.reveal === "row"
      ? 0
      : innerGap(movers.length, cfg.innerSpread, cfg.innerMost, cfg.innerLeast);
  for (const [index, mover] of movers.entries()) {
    const reach =
      Number.parseFloat(getComputedStyle(mover).fontSize) * MASK_REACH_EM + 1;
    gsap.set(mover, { yPercent: 100, y: reach });
    timeline.to(
      mover,
      {
        yPercent: 0,
        y: 0,
        duration: cfg.textDuration,
        ease: cfg.textEase,
      },
      index * gap,
    );
  }
  for (const rule of rules) {
    const scale = rule.dataset.revealRule === "y" ? "scaleY" : "scaleX";
    gsap.set(rule, { [scale]: 0 });
    timeline.to(
      rule,
      { [scale]: 1, duration: cfg.ruleDuration, ease: cfg.ruleEase },
      0,
    );
  }
  playing.set(unit, timeline);
  return timeline;
}

function settle(unit: HTMLElement) {
  playing.delete(unit);
  clearPieces(unit);
  unit.dataset.revealed = "";
}

function reset(unit: HTMLElement) {
  if (!unit.hasAttribute("data-revealed") && !playing.has(unit)) return;
  playing.get(unit)?.kill();
  playing.delete(unit);
  clearPieces(unit);
  delete unit.dataset.revealed;
}

function clearPieces(unit: HTMLElement) {
  const movers = piecesOf(unit, MOVER);
  for (const mover of movers) {
    mover.style.transform = "";
    if (mover.parentElement) mover.parentElement.style.clipPath = "";
  }
  for (const rule of piecesOf(unit, RULE)) {
    rule.style.transform = "";
  }
}

function show(unit: HTMLElement, activeSession: number) {
  whenHydrated(unit, activeSession, () => {
    unit.dataset.revealed = "";
  });
}

function whenHydrated(
  unit: HTMLElement,
  activeSession: number,
  then: () => void,
) {
  if (hydrated(unit)) return then();
  const since = performance.now();
  const check = () => {
    if (activeSession !== sessionId || !unit.isConnected) return;
    if (hydrated(unit) || performance.now() - since > HYDRATION_WAIT_MS) {
      then();
    } else requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
}

const hydrated = (element: Element) =>
  Object.keys(element).some((key) => key.startsWith(REACT_FIBER));

function showStray(roots: HTMLElement[], activeSession: number) {
  for (const unit of document.querySelectorAll<HTMLElement>(
    `${UNIT}:not([data-revealed])`,
  )) {
    const elsewhere =
      !roots.some((root) => root.contains(unit)) &&
      !unit.closest("[data-ghost]");
    if (elsewhere && isShown(unit)) show(unit, activeSession);
  }
}

function unitsIn(roots: Iterable<Element>): HTMLElement[] {
  return inDocumentOrder(
    [...roots].flatMap((root) => [
      ...(root instanceof HTMLElement && root.matches(UNIT) ? [root] : []),
      ...root.querySelectorAll<HTMLElement>(UNIT),
    ]),
  );
}

function piecesOf(unit: HTMLElement, selector: string): HTMLElement[] {
  return [...unit.querySelectorAll<HTMLElement>(selector)].filter(
    (piece) => piece.parentElement?.closest(UNIT) === unit,
  );
}

function inReadingOrder(elements: HTMLElement[]): HTMLElement[] {
  const placed = elements.map((element) => ({
    element,
    box: element.getBoundingClientRect(),
  }));
  const middle = (box: DOMRect) => box.top + box.height / 2;
  return placed
    .sort((a, b) => {
      const apart = middle(a.box) - middle(b.box);
      const sameLine =
        Math.abs(apart) < Math.min(a.box.height, b.box.height) / 2;
      return sameLine ? a.box.left - b.box.left : apart;
    })
    .map(({ element }) => element);
}

function inDocumentOrder(elements: HTMLElement[]): HTMLElement[] {
  return [...new Set(elements)].sort((a, b) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );
}

function watchLate(roots: HTMLElement[], arrive: (unit: HTMLElement) => void) {
  const watcher = new MutationObserver((records) => {
    const added = records.flatMap((record) =>
      [...record.addedNodes].filter(
        (node): node is HTMLElement => node instanceof HTMLElement,
      ),
    );
    for (const unit of unitsIn(added)) {
      if (!unit.hasAttribute("data-revealed")) arrive(unit);
    }
  });
  for (const root of roots) {
    watcher.observe(root, { childList: true, subtree: true });
  }
  return { dispose: () => watcher.disconnect() };
}
