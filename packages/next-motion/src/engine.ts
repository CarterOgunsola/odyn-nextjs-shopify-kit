"use client";

import { startTransition } from "react";
import type { gsap as Gsap } from "gsap";
import { motionConfig, type GsapModule } from "./config";
import { focusAfterReveal, keepFocus } from "./focus";
import { freeze, type Ghost } from "./ghost";
import {
  enters,
  leaves,
  shownPage,
  whenEnterAdded,
  type Part,
  type Played,
} from "./page";
import {
  BAR,
  barProgress,
  countLoad,
  progressBar,
  trackLoad,
} from "./progress";
import {
  firstScreenPictures,
  fontsLoaded,
  frame,
  holdsReleased,
  holdsSettled,
  ready,
  resetHolds,
} from "./ready";
import {
  currentEntryKey,
  hashTarget,
  recallScroll,
  rememberScroll,
  scrollToTarget,
  scrollToY,
  watchScroll,
} from "./scroll";
import {
  setMotionState,
  type Direction,
  type Phase,
  type VisitKind,
} from "./state";
import {
  none,
  pickTransition,
  type Choice,
  type Transition,
  type TransitionContext,
} from "./transitions";

export type Visit = {
  id: number;
  kind: VisitKind;
  direction: Direction;
  from: { url: URL; entryKey: string | null };
  to: { url: URL; entryKey: string | null; committedPath?: string };
  trigger: {
    source: "link" | "api" | "history" | "initial";
    el?: Element;
    rect?: DOMRect;
  };
  transition: { name: string; mode: "overlap" | "hold" | "cut"; rule?: string };
  scroll: "top" | "hash" | "restore" | "none";
  focus: "h1" | "hash" | "body" | false;
  phase: Phase;
  signal: AbortSignal;
  timing: Partial<
    Record<"start" | "commit" | "ready" | "reveal" | "end", number>
  >;
};

export const PHASES: readonly Phase[] = [
  "loading",
  "leaving",
  "pending",
  "holding",
  "entering",
  "idle",
];

export const canAdvance = (from: Phase, to: Phase) =>
  PHASES.indexOf(to) > PHASES.indexOf(from);

export type Interruption =
  "ignore" | "end-load" | "end-exit" | "retarget" | "end-enter" | "start";

export function interruption(
  phase: Phase | null,
  sameDestination: boolean,
): Interruption {
  if (phase === null || phase === "idle") return "start";
  if (sameDestination) return "ignore";
  switch (phase) {
    case "loading":
      return "end-load";
    case "leaving":
      return "end-exit";
    case "pending":
    case "holding":
      return "retarget";
    case "entering":
      return "end-enter";
  }
}

export type RouterLike = {
  push(href: string, options?: { scroll?: boolean }): void;
  replace(href: string, options?: { scroll?: boolean }): void;
  prefetch(href: string): void;
};

type Owned = { finish: () => void; settle: () => void; done: Promise<void> };

type Running = {
  visit: Visit;
  controller: AbortController;
  transition: Transition;
  ghost: Ghost | null;
  from: HTMLElement | null;
  left: unknown;
  leaving: Promise<void>;
  owned: Set<Owned>;
  release: (() => void) | null;
  covered: Set<HTMLElement>;
  generation: number;
  committed: boolean;
  startedOn: Element | null;
  started: number;
  safety: ReturnType<typeof setTimeout>;
  bar: { done: (cut?: boolean) => void } | null;
  barTimer: ReturnType<typeof setTimeout> | null;
  stopLoad?: () => void;
  revertLeave?: () => void;
};

let router: RouterLike | null = null;
let running: Running | null = null;
let nextId = 0;
let booted = false;
let shownUrl: URL | null = null;
let committedPath: string | null = null;
let expecting: string | null = null;
let plain: string | null = null;

export type Traversing = {
  direction: Direction;
  userAgentAnimated: boolean;
  from: { key: string; url: string | null };
};

let traversing: Traversing | null = null;

const reducedMotion = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

const firstVisit = () => document.documentElement.dataset.visit !== "return";
const pathOf = (url: URL) => url.pathname;

export type SharedPage = {
  paths: (path: string) => boolean;
  visit: (url: URL) => boolean;
};

let sharedPage: SharedPage | null = null;

const onePage = (a: URL, b: URL) =>
  pathOf(a) === pathOf(b) ||
  (sharedPage !== null &&
    sharedPage.paths(pathOf(a)) &&
    sharedPage.paths(pathOf(b)));

export function shareOnePage(page: SharedPage) {
  sharedPage = page;
  return () => {
    if (sharedPage === page) sharedPage = null;
  };
}

export function visitSharedPage(url: URL) {
  const page = sharedPage;
  if (!page || running || url.pathname === location.pathname) return false;
  if (!page.paths(location.pathname) || !page.paths(url.pathname)) {
    return false;
  }
  return page.visit(url);
}

const hrefOf = (url: URL) => `${url.pathname}${url.search}${url.hash}`;
const sameDestination = (a: URL, b: URL) =>
  a.pathname === b.pathname && a.search === b.search;
const isCommittedPath = (url: URL) =>
  url.pathname === (committedPath ?? location.pathname);

let gsapModule: Promise<GsapModule> | null = null;
let motionLoaded = false;

export const isMotionLoaded = () => motionLoaded;

export function loadMotion(): Promise<GsapModule> {
  if (!gsapModule) {
    const loader =
      motionConfig().loadGsap ??
      (() => import("./gsap").then((mod) => mod.initGsap()));
    gsapModule = loader().then(
      (mod) => {
        motionLoaded = true;
        for (const callback of motionConfig().onMotionLoaded) callback();
        return mod;
      },
      (error: unknown) => {
        gsapModule = null;
        throw error;
      },
    );
  }
  return gsapModule;
}

export const engineReady = () => booted && router !== null;
export const runningVisit = () => running?.visit ?? null;

export function ghostLinkAt(x: number, y: number) {
  const r = running;
  if (
    !r?.ghost ||
    (r.visit.phase !== "pending" && r.visit.phase !== "holding")
  ) {
    return null;
  }
  return r.ghost.linkAt(x, y);
}

export function prefetch(href: string) {
  router?.prefetch(href);
}

export function setRouter(next: RouterLike) {
  router = next;
}

export function boot(next: RouterLike) {
  router = next;
  const html = document.documentElement;
  html.dataset.motion = "on";
  if (booted) return;
  booted = true;
  shownUrl = new URL(location.href);
  committedPath = location.pathname;
  history.scrollRestoration = "manual";
  watchScroll(currentEntryKey, scrollAtRest);
  addEventListener("pagehide", onPageHide);
  addEventListener("pageshow", onPageShow);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && running && running.visit.kind !== "initial") {
      finish(running);
    }
  });
  whenEnterAdded((part) => {
    const phase = running?.visit.phase ?? "idle";
    if (phase !== "idle" && phase !== "entering") return;
    void loadMotion()
      .then(({ gsap }) => {
        const currentPhase = running?.visit.phase ?? "idle";
        if (currentPhase !== "idle" && currentPhase !== "entering") return;
        const visit = running?.visit ?? lastVisit;
        if (visit && part.element.isConnected) {
          playPart(part, gsap, visit, running);
        }
      })
      .catch(() => {});
  });
  initialVisit();
}

let lastVisit: Visit | null = null;

function initialVisit() {
  const url = new URL(location.href);
  const choice = pickTransition({
    from: null,
    to: url,
    kind: "initial",
    direction: "none",
  });
  const r = createRunning({
    kind: "initial",
    direction: "none",
    to: url,
    trigger: { source: "initial" },
    choice,
    mode: choice.transition.mode === "cut" ? "cut" : "overlap",
    phase: "loading",
  });
  running = r;
  publish(r);
  if (performance.now() > FALLBACK_MS) markEntered(document);
  trackLoad(() => fontsLoaded());
  trackLoad(() => picturesDecoded());
  trackLoad(() => holdsReleased());
  requestAnimationFrame(() => {
    if (running !== r) return;
    const count = countLoad();
    r.stopLoad = count.stop;
    void count.done.then(() => {
      if (running !== r) return;
      void enterPage(r, r.generation);
    });
  });
}

const FALLBACK_MS = 4000;

async function picturesDecoded() {
  await frame();
  const page = shownPage();
  if (!page) return;
  await Promise.all(
    firstScreenPictures(page).map((image) => image.decode().catch(() => {})),
  );
}

export type VisitRequest = {
  url: URL;
  kind: "push" | "replace";
  source: "link" | "api";
  el?: Element;
  rect?: DOMRect;
  transition?: string | null;
  scroll?: boolean;
};

export function go(request: VisitRequest): boolean {
  if (!engineReady()) return false;
  const r = running;
  if (isCommittedPath(request.url)) {
    if (r) finish(r);
    navigate(request.kind, request.url, request.scroll !== false);
    return true;
  }
  if (r) {
    const action = interruption(
      r.visit.phase,
      sameDestination(r.visit.to.url, request.url),
    );
    if (action === "ignore") return true;
    if (action === "retarget") {
      retarget(r, request, { push: true });
      return true;
    }
    if (action === "end-exit") {
      exitEnded(r, { release: false });
      retarget(r, request, { push: true });
      r.release?.();
      return true;
    }
    finish(r);
  }
  begin(request);
  return true;
}

function begin(request: VisitRequest) {
  const choice = pickTransition({
    from: shownUrl,
    to: request.url,
    kind: request.kind,
    direction: "forward",
    trigger: request.el,
    linkName: request.transition,
  });
  const mode = modeFor(choice.transition);
  const r = createRunning({
    kind: request.kind,
    direction: "forward",
    to: request.url,
    trigger: { source: request.source, el: request.el, rect: request.rect },
    choice,
    mode,
    phase: mode === "hold" ? "leaving" : "pending",
    scroll: request.scroll === false ? "none" : undefined,
  });
  running = r;
  rememberScroll(currentEntryKey());
  if (mode !== "cut") void loadMotion().catch(() => {});
  if (mode === "hold") {
    publish(r);
    const held = new Promise<void>((resolve) => {
      r.release = resolve;
    });
    startLeave(r);
    expecting = hrefOf(request.url);
    startTransition(async () => {
      navigate(request.kind, request.url);
      await held;
    });
    void r.leaving.then(() => {
      if (running === r && r.visit.phase === "leaving") exitEnded(r);
    });
    return;
  }
  if (mode === "overlap") cover(r, freeze());
  publish(r);
  startLeave(r);
  startBar(r);
  expecting = hrefOf(request.url);
  navigate(request.kind, request.url);
}

function navigate(kind: "push" | "replace", url: URL, scroll = false) {
  if (kind === "replace") router?.replace(hrefOf(url), { scroll });
  else router?.push(hrefOf(url), { scroll });
}

function modeFor(transition: Transition): "overlap" | "hold" | "cut" {
  if (transition.mode === "cut" || reducedMotion() || document.hidden) {
    return "cut";
  }
  return transition.mode;
}

function retarget(
  r: Running,
  request: VisitRequest | { url: URL; kind: VisitKind },
  { push }: { push: boolean },
) {
  r.controller.abort();
  r.controller = new AbortController();
  r.generation++;
  r.committed = false;
  const kind = request.kind;
  const direction =
    kind === "traverse" ? (traversing?.direction ?? "back") : "forward";
  const toUrl = request.url;
  const backToStart =
    kind === "traverse" && pathOf(toUrl) === pathOf(r.visit.from.url);
  const choice: Choice = backToStart
    ? { transition: none, rule: "back to the page on screen" }
    : pickTransition({
        from: r.visit.from.url,
        to: toUrl,
        kind,
        direction,
        trigger: "el" in request ? request.el : undefined,
        linkName: "transition" in request ? request.transition : null,
      });
  const mode =
    r.ghost && choice.transition.mode !== "cut" && !reducedMotion()
      ? "overlap"
      : "cut";
  r.transition = choice.transition;
  r.visit = {
    ...r.visit,
    id: ++nextId,
    kind,
    direction,
    to: { url: toUrl, entryKey: null },
    trigger:
      "source" in request
        ? { source: request.source, el: request.el, rect: request.rect }
        : { source: "history" },
    transition: { name: choice.transition.name, mode, rule: choice.rule },
    scroll: scrollFor(kind, toUrl),
    focus: focusFor(kind, toUrl),
    phase: "pending",
    signal: r.controller.signal,
    timing: { start: performance.now() },
  };
  publish(r);
  if (push && "source" in request) {
    expecting = hrefOf(toUrl);
    navigate(request.kind, toUrl);
  }
}

export function routerStarted(
  href: string,
  type: "push" | "replace" | "traverse",
) {
  const url = new URL(href, location.href);
  if (expecting !== null && hrefOf(url) === expecting && type !== "traverse") {
    expecting = null;
    return;
  }
  expecting = null;
  if (!engineReady()) return;
  if (
    url.origin !== location.origin ||
    !motionConfig().isPageRoute(url.pathname)
  ) {
    if (running) finish(running);
    return;
  }
  const info = traversing;
  traversing = null;
  const r = running;
  const onScreen = shownUrl ?? url;

  if (type === "traverse") {
    if (
      isCommittedPath(url) ||
      ((!r || !r.committed) && onePage(url, onScreen))
    ) {
      if (r) finish(r);
      if (info?.from.url == null || queryOf(info.from.url) !== url.search) {
        restoreAfterCommit(currentEntryKey());
      }
      return;
    }
    if (r) {
      traversing = info;
      const action = interruption(r.visit.phase, false);
      if (action === "end-exit") {
        exitEnded(r, { release: false });
        retarget(r, { url, kind: "traverse" }, { push: false });
        traversing = null;
        r.release?.();
        return;
      }
      if (action === "retarget") {
        retarget(r, { url, kind: "traverse" }, { push: false });
        traversing = null;
        return;
      }
      traversing = null;
      finish(r);
    }
    beginFromRouter({
      url,
      kind: "traverse",
      direction: info?.direction ?? "back",
      cut: info?.userAgentAnimated ?? false,
      fromKey: info?.from.key,
    });
    return;
  }

  const isPlain = plain !== null && plain === hrefOf(url);
  plain = null;
  if (isCommittedPath(url)) {
    if (r) finish(r);
    return;
  }
  if (r) {
    const action = interruption(
      r.visit.phase,
      sameDestination(r.visit.to.url, url),
    );
    if (action === "ignore") return;
    if (action === "retarget") {
      retarget(r, { url, kind: type }, { push: false });
      return;
    }
    if (action === "end-exit") {
      exitEnded(r, { release: false });
      retarget(r, { url, kind: type }, { push: false });
      r.release?.();
      return;
    }
    finish(r);
  }
  rememberScroll(currentEntryKey());
  beginFromRouter({ url, kind: type, direction: "forward", cut: isPlain });
}

function beginFromRouter({
  url,
  kind,
  direction,
  cut,
  fromKey,
}: {
  url: URL;
  kind: VisitKind;
  direction: Direction;
  cut: boolean;
  fromKey?: string;
}) {
  const choice: Choice = cut
    ? {
        transition: none,
        rule: kind === "traverse" ? "the browser animated it" : "link: none",
      }
    : pickTransition({ from: shownUrl, to: url, kind, direction });
  const mode = modeFor(choice.transition) === "cut" ? "cut" : "overlap";
  const r = createRunning({
    kind,
    direction,
    to: url,
    trigger: { source: kind === "traverse" ? "history" : "api" },
    choice,
    mode,
    phase: "pending",
    fromKey,
  });
  running = r;
  if (mode === "overlap") cover(r, freeze());
  publish(r);
  startLeave(r);
  startBar(r, kind === "traverse");
  if (mode !== "cut") void loadMotion().catch(() => {});
}

export function noteTraverse(info: Traversing) {
  traversing = info;
}

const scrollAtRest = () => !running || running.visit.kind === "initial";

export function leavingEntry() {
  if (scrollAtRest()) rememberScroll(currentEntryKey());
}

const queryOf = (href: string) => {
  try {
    return new URL(href, location.href).search;
  } catch {
    return null;
  }
};

function restoreAfterCommit(key: string) {
  const startY = scrollY;
  let cancelled = false;
  const onUserScroll = () => {
    if (scrollY !== startY) cancelled = true;
  };
  addEventListener("scroll", onUserScroll, { passive: true });
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      removeEventListener("scroll", onUserScroll);
      if (cancelled || !scrollAtRest()) return;
      const y = recallScroll(key);
      if (y !== null && currentEntryKey() === key) scrollToY(y);
    });
  });
}

export function notePlain(href: string) {
  plain = href;
}

export function committed(pathname: string) {
  committedPath = pathname;
  const r = running;
  if (!r || r.visit.kind === "initial") {
    shownUrl = new URL(location.href);
    if (!r) motionConfig().reveal?.catchUp(shownPage());
    return;
  }
  if (r.visit.phase === "entering") return;
  if (r.visit.phase === "leaving") exitEnded(r);
  r.committed = true;
  r.revertLeave?.();
  r.revertLeave = undefined;
  advance(r, "holding");
  r.visit.to = {
    ...r.visit.to,
    committedPath: pathname,
    entryKey: currentEntryKey(),
  };
  r.visit.timing.commit = performance.now();
  const page = shownPage();
  if (r.ghost) markCovered(r, page);
  resetHolds();
  placeScroll(r, page, false);
  publish(r);
  const generation = ++r.generation;
  void revealWhenReady(r, generation);
}

async function revealWhenReady(r: Running, generation: number) {
  const { signal } = r.controller;
  await ready(shownPage(), signal);
  if (running !== r || r.generation !== generation) return;
  r.visit.timing.ready = performance.now();
  placeScroll(r, shownPage(), true);
  await r.leaving;
  if (running !== r || r.generation !== generation) return;
  await enterPage(r, generation);
}

function placeScroll(r: Running, page: HTMLElement | null, again: boolean) {
  const { scroll } = r.visit;
  if (scroll === "none") return;
  if (again && r.visit.transition.mode === "cut" && scrollY !== placedAt) {
    return;
  }
  if (scroll === "restore") {
    scrollToY(recallScroll(currentEntryKey()) ?? 0);
  } else if (scroll === "hash") {
    const target = hashTarget(page, r.visit.to.url.hash);
    if (target) scrollToTarget(target);
    else if (!again) scrollToY(0);
  } else {
    scrollToY(0);
  }
  placedAt = scrollY;
}

let placedAt = 0;

async function enterPage(r: Running, generation: number) {
  const visit = r.visit;
  const page = shownPage();
  const method =
    visit.transition.mode === "cut"
      ? undefined
      : visit.kind === "initial"
        ? r.transition.once
        : r.transition.enter;
  const reveal = motionConfig().reveal;
  const roots = reveal ? reveal.roots(page) : [];
  const instant = visit.transition.mode === "cut" || reducedMotion();
  const needsGsap =
    !!method ||
    (!instant && !!reveal && reveal.hasUnits(roots)) ||
    [...enters].some((part) => page?.contains(part.element));
  const motion = needsGsap ? await loadMotion().catch(() => null) : null;
  if (running !== r || r.generation !== generation) return;
  advance(r, "entering");
  visit.timing.reveal = performance.now();
  uncover(r);
  if (!method || !motion) {
    r.ghost?.remove();
    r.ghost = null;
  }
  r.bar?.done();
  r.bar = null;
  markEntered(page ?? document);
  const focused =
    visit.kind === "initial"
      ? null
      : focusAfterReveal({
          page,
          kind: visit.kind,
          hash: visit.to.url.hash,
          startedOn: r.startedOn,
        });
  shownUrl = new URL(location.href);
  publish(r);
  let revealDelay = 0;
  if (motion) {
    const { gsap } = motion;
    if (method) {
      own(
        r,
        call(
          method,
          transitionContext(r, gsap, page, (seconds) => {
            revealDelay = seconds;
          }),
        ),
      );
    }
    for (const part of enters) {
      if (page?.contains(part.element) && part.element.isConnected) {
        playPart(part, gsap, visit, r);
      }
    }
  }
  if (reveal) {
    const revealing = reveal.start(motion?.gsap ?? null, roots, {
      delay: revealDelay,
      instant,
    });
    if (revealing) own(r, revealing);
  }
  if (instant) {
    for (const owned of r.owned) owned.finish();
  }
  await Promise.all([...r.owned].map((owned) => owned.done));
  if (running !== r || r.generation !== generation) return;
  finish(r);
  keepFocus(focused);
}

function markEntered(root: ParentNode) {
  for (const element of root.querySelectorAll<HTMLElement>(
    "[data-enter]:not([data-entered])",
  )) {
    element.dataset.entered = "";
  }
}

function startLeave(r: Running) {
  const leave = r.transition.leave;
  const hold = r.visit.transition.mode === "hold";
  const page = shownPage();
  const pageLeaves = hold
    ? [...leaves].filter((part) => page?.contains(part.element))
    : [];
  if (r.visit.transition.mode === "cut" || (!leave && !pageLeaves.length)) {
    r.leaving = Promise.resolve();
    return;
  }
  r.leaving = loadMotion()
    .then(async ({ gsap }) => {
      if (running !== r || r.controller.signal.aborted) return;
      if (hold && r.visit.phase !== "leaving") return;
      const playing: Promise<void>[] = [];
      if (leave) {
        const captured: { value: Played } = { value: undefined };
        let ownedEntry: Owned | null = null;
        const context = gsap.context(() => {
          captured.value = call(leave, transitionContext(r, gsap, null));
        });
        r.left = captured.value;
        ownedEntry = registerOwned(r, captured.value);
        if (ownedEntry) playing.push(ownedEntry.done);
        if (hold) {
          r.revertLeave = () => {
            context.revert();
            ownedEntry?.settle();
          };
        }
      }
      for (const part of pageLeaves) {
        playing.push(playPart(part, gsap, r.visit, r));
      }
      await Promise.all(playing);
    })
    .catch((error: unknown) => {
      console.error("A leave failed; going on.", error);
    });
}

function exitEnded(r: Running, { release = true } = {}) {
  if (r.visit.phase !== "leaving") return;
  for (const owned of r.owned) owned.finish();
  advance(r, "pending");
  if (!r.ghost) cover(r, freeze());
  publish(r);
  startBar(r);
  if (release) r.release?.();
}

function finish(r: Running) {
  if (running === r) running = null;
  clearTimeout(r.safety);
  if (r.barTimer) clearTimeout(r.barTimer);
  r.stopLoad?.();
  r.controller.abort();
  for (const owned of [...r.owned]) owned.finish();
  r.release?.();
  r.revertLeave?.();
  r.ghost?.remove();
  r.ghost = null;
  uncover(r);
  r.bar?.done(true);
  r.bar = null;
  markEntered(shownPage() ?? document);
  motionConfig().reveal?.catchUp(shownPage());
  r.visit.phase = "idle";
  r.visit.timing.end = performance.now();
  lastVisit = r.visit;
  shownUrl = new URL(location.href);
  if (running === null) publishIdle();
}

function onPageHide() {
  rememberScroll(currentEntryKey());
  if (running) finish(running);
  history.scrollRestoration = "auto";
}

function onPageShow(event: PageTransitionEvent) {
  if (!event.persisted) return;
  history.scrollRestoration = "manual";
  if (running) finish(running);
  markEntered(document);
  publishIdle();
}

function createRunning({
  kind,
  direction,
  to,
  trigger,
  choice,
  mode,
  phase,
  scroll,
  fromKey = currentEntryKey(),
}: {
  kind: VisitKind;
  direction: Direction;
  to: URL;
  trigger: Visit["trigger"];
  choice: Choice;
  mode: "overlap" | "hold" | "cut";
  phase: Phase;
  scroll?: Visit["scroll"];
  fromKey?: string;
}): Running {
  const controller = new AbortController();
  const from = shownUrl ?? new URL(location.href);
  const r: Running = {
    visit: {
      id: ++nextId,
      kind,
      direction,
      from: { url: from, entryKey: fromKey },
      to: { url: to, entryKey: null },
      trigger,
      transition: { name: choice.transition.name, mode, rule: choice.rule },
      scroll: kind === "initial" ? "none" : (scroll ?? scrollFor(kind, to)),
      focus: kind === "initial" ? false : focusFor(kind, to),
      phase,
      signal: controller.signal,
      timing: { start: performance.now() },
    },
    controller,
    transition: choice.transition,
    ghost: null,
    from: null,
    left: undefined,
    leaving: Promise.resolve(),
    owned: new Set(),
    release: null,
    covered: new Set(),
    generation: 0,
    committed: false,
    startedOn: document.activeElement,
    started: performance.now(),
    safety: setTimeout(() => {
      if (running === r) finish(r);
    }, motionConfig().safetyMs),
    bar: null,
    barTimer: null,
  };
  if (mode === "hold") r.from = shownPage();
  return r;
}

const scrollFor = (kind: VisitKind, url: URL): Visit["scroll"] =>
  kind === "traverse" ? "restore" : url.hash ? "hash" : "top";

const focusFor = (kind: VisitKind, url: URL): Visit["focus"] =>
  kind === "traverse" ? "body" : url.hash ? "hash" : "h1";

function advance(r: Running, phase: Phase) {
  if (canAdvance(r.visit.phase, phase)) r.visit.phase = phase;
}

function cover(r: Running, ghost: Ghost) {
  r.ghost = ghost;
  r.from = ghost.page;
  markCovered(r, shownPage());
}

function markCovered(r: Running, page: HTMLElement | null) {
  if (!page) return;
  r.covered.add(page);
  page.inert = true;
  page.setAttribute("aria-busy", "true");
}

function uncover(r: Running) {
  for (const page of r.covered) {
    page.inert = false;
    page.removeAttribute("aria-busy");
  }
  r.covered.clear();
}

function startBar(r: Running, traverse = false) {
  if (r.bar || r.barTimer || r.visit.transition.mode === "cut") return;
  if (r.transition.ownsWait && !traverse) return;
  const show = () => {
    r.barTimer = null;
    if (running !== r || r.bar || r.visit.phase === "entering") return;
    r.bar = progressBar(() => visitProgress(r));
  };
  if (traverse) {
    requestAnimationFrame(() => {
      if (running === r && !r.committed) show();
    });
  }
  r.barTimer = setTimeout(show, BAR.delay);
}

function transitionContext(
  r: Running,
  gsap: typeof Gsap,
  to: HTMLElement | null,
  revealAt: (seconds: number) => void = () => {},
): TransitionContext {
  return {
    visit: r.visit,
    gsap,
    trigger: { el: r.visit.trigger.el, rect: r.visit.trigger.rect },
    from: r.from,
    ghost: r.ghost,
    to,
    left: r.left,
    reducedMotion: reducedMotion(),
    firstVisit: firstVisit(),
    signal: r.controller.signal,
    revealAt,
    progress: () => visitProgress(r),
  };
}

function visitProgress(r: Running) {
  return barProgress({
    elapsed: (performance.now() - r.started) / 1000,
    committed: r.committed,
    holds: holdsSettled(),
  });
}

function call(
  method: (ctx: TransitionContext) => Played,
  ctx: TransitionContext,
): Played {
  try {
    return method(ctx);
  } catch (error) {
    console.error(
      `The "${ctx.visit.transition.name}" transition failed; cutting to its end.`,
      error,
    );
    return undefined;
  }
}

function playPart(
  part: Part,
  gsap: typeof Gsap,
  visit: Visit,
  r: Running | null,
): Promise<void> {
  part.revert?.();
  const signal = r?.controller.signal ?? new AbortController().signal;
  const captured: { value: Played } = { value: undefined };
  const context = gsap.context(() => {
    try {
      captured.value = part.play({
        visit,
        gsap,
        reducedMotion: reducedMotion(),
        firstVisit: firstVisit(),
        signal,
      });
    } catch (error) {
      console.error("A page enter or leave failed; going on.", error);
    }
  }, part.element);
  if (!r) {
    part.revert = () => context.revert();
    if (reducedMotion()) captured.value?.progress(1);
    return Promise.resolve();
  }
  const ownedEntry = registerOwned(r, captured.value);
  part.revert = () => {
    context.revert();
    ownedEntry?.settle();
  };
  return ownedEntry ? ownedEntry.done : Promise.resolve();
}

function registerOwned(r: Running, result: Played): Owned | null {
  if (!result) return null;
  const timeline = result;
  let settled = false;
  let resolveDone = () => {};
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });
  const settle = () => {
    if (settled) return;
    settled = true;
    r.owned.delete(owned);
    resolveDone();
  };
  const owned: Owned = {
    finish: () => {
      timeline.progress(1);
      settle();
    },
    settle,
    done,
  };
  r.owned.add(owned);
  if (r.controller.signal.aborted || reducedMotion()) {
    owned.finish();
    return owned;
  }
  const prevInterrupt = timeline.eventCallback("onInterrupt");
  timeline.eventCallback("onInterrupt", () => {
    if (typeof prevInterrupt === "function") prevInterrupt();
    settle();
  });
  void timeline.then(settle);
  return owned;
}

function own(r: Running, result: Played): Promise<void> {
  const entry = registerOwned(r, result);
  return entry ? entry.done : Promise.resolve();
}

function publish(r: Running) {
  const html = document.documentElement;
  html.dataset.phase = r.visit.phase;
  if (r.visit.direction === "none") delete html.dataset.visitDirection;
  else html.dataset.visitDirection = r.visit.direction;
  const covered =
    r.visit.kind !== "initial" &&
    r.visit.phase !== "entering" &&
    r.visit.phase !== "idle";
  setMotionState({
    visit: {
      id: r.visit.id,
      kind: r.visit.kind,
      direction: r.visit.direction,
      from: hrefOf(r.visit.from.url),
      to: hrefOf(r.visit.to.url),
      phase: r.visit.phase,
      transition: r.visit.transition.name,
      mode: r.visit.transition.mode,
      rule: r.visit.transition.rule,
    },
    heldPath: covered ? pathOf(r.visit.from.url) : null,
  });
}

function publishIdle() {
  const html = document.documentElement;
  html.dataset.phase = "idle";
  delete html.dataset.visitDirection;
  setMotionState({ visit: null, heldPath: null });
}
