import { motionConfig } from "./config";
import {
  engineReady,
  ghostLinkAt,
  go,
  leavingEntry,
  loadMotion,
  notePlain,
  noteTraverse,
  prefetch,
  runningVisit,
  visitSharedPage,
} from "./engine";
import { currentEntryKey } from "./scroll";

const INTENT_DELAY = 80;

let catching = false;

export function catchNavigations(): () => void {
  if (catching) return () => {};
  catching = true;
  addEventListener("click", onClick, { capture: true });
  addEventListener("pointerover", onIntent, { capture: true, passive: true });
  addEventListener("focusin", onIntent, { capture: true, passive: true });
  addEventListener("touchstart", onIntent, { capture: true, passive: true });
  const navigation = (window as WindowWithNavigation).navigation;
  navigation?.addEventListener("navigate", onNavigate as EventListener);
  return () => {
    if (!catching) return;
    catching = false;
    clearTimeout(intentTimer);
    removeEventListener("click", onClick, { capture: true });
    removeEventListener("pointerover", onIntent, { capture: true });
    removeEventListener("focusin", onIntent, { capture: true });
    removeEventListener("touchstart", onIntent, { capture: true });
    navigation?.removeEventListener("navigate", onNavigate as EventListener);
  };
}

type WindowWithNavigation = Window & {
  navigation?: EventTarget & {
    currentEntry?: { index: number; key: string; url: string | null } | null;
  };
};

type NavigateEvent = Event & {
  navigationType: string;
  destination: { index: number; sameDocument?: boolean };
  hasUAVisualTransition?: boolean;
};

function onNavigate(event: NavigateEvent) {
  const type = event.navigationType;
  if (type !== "push" && type !== "traverse") return;
  leavingEntry();
  if (type !== "traverse") return;
  const current = (window as WindowWithNavigation).navigation?.currentEntry;
  noteTraverse({
    direction:
      event.destination.index < (current?.index ?? 0) ? "back" : "forward",
    userAgentAnimated: event.hasUAVisualTransition === true,
    from: { key: currentEntryKey(), url: current?.url ?? null },
  });
}

export function isPlainClick(
  event: Pick<
    MouseEvent,
    | "button"
    | "metaKey"
    | "ctrlKey"
    | "shiftKey"
    | "altKey"
    | "defaultPrevented"
  >,
) {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    !event.defaultPrevented
  );
}

export function takeableUrl(
  link: HTMLAnchorElement,
  here: Pick<Location, "origin" | "pathname" | "search">,
  isPageRoute: (pathname: string) => boolean = motionConfig().isPageRoute,
): URL | null {
  if (link.target && link.target !== "_self") return null;
  if (link.hasAttribute("download")) return null;
  const href = link.getAttribute("href");
  if (!href || href.startsWith("#")) return null;
  let url: URL;
  try {
    url = new URL(link.href);
  } catch {
    return null;
  }
  if (url.origin !== here.origin) return null;
  if (!isPageRoute(url.pathname)) return null;
  if (
    url.hash &&
    url.pathname === here.pathname &&
    url.search === here.search
  ) {
    return null;
  }
  return url;
}

function isInertOrGhost(element: Element): boolean {
  for (let at: Element | null = element; at; at = at.parentElement) {
    if (
      at instanceof HTMLElement &&
      (at.inert || at.hasAttribute("data-ghost"))
    ) {
      return true;
    }
  }
  return false;
}

function onClick(event: MouseEvent) {
  if (!isPlainClick(event) || !engineReady()) return;
  const targetEl = event.target instanceof Element ? event.target : null;
  const liveLink = targetEl?.closest("a[href]") ?? null;
  const isKeyboard =
    event.detail === 0 && event.clientX === 0 && event.clientY === 0;
  const preferLive =
    isKeyboard ||
    targetEl?.closest("dialog[open]") !== null ||
    (liveLink instanceof HTMLAnchorElement && !isInertOrGhost(liveLink));
  const link = preferLive
    ? liveLink
    : (ghostLinkAt(event.clientX, event.clientY) ?? liveLink);
  if (!(link instanceof HTMLAnchorElement)) return;
  if (link.dataset.transition === "none") {
    const url = takeableUrl(link, location);
    if (url) notePlain(`${url.pathname}${url.search}${url.hash}`);
    return;
  }
  const url = takeableUrl(link, location);
  if (!url) return;
  if (visitSharedPage(url)) {
    event.preventDefault();
    return;
  }
  if (!runningVisit() && url.pathname === location.pathname) return;
  event.preventDefault();
  go({
    url,
    kind: link.dataset.replace !== undefined ? "replace" : "push",
    source: "link",
    el: link,
    rect: link.getBoundingClientRect(),
    transition: link.dataset.transition,
    scroll: link.dataset.scroll !== "false",
  });
}

export type VisitOptions = {
  replace?: boolean;
  transition?: string;
  scroll?: boolean;
};

export function visit(href: string, options: VisitOptions = {}) {
  const url = new URL(href, location.href);
  const taken =
    url.origin === location.origin &&
    motionConfig().isPageRoute(url.pathname) &&
    go({
      url,
      kind: options.replace ? "replace" : "push",
      source: "api",
      transition: options.transition,
      scroll: options.scroll,
    });
  if (taken) return;
  if (options.replace) location.replace(url.href);
  else location.assign(url.href);
}

let intentTimer: ReturnType<typeof setTimeout> | undefined;
const warmed = new Set<string>();

function onIntent(event: Event) {
  const link =
    event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!(link instanceof HTMLAnchorElement)) {
    if (event.type === "touchstart" && motionConfig().warmOnWheel) {
      void loadMotion().catch(() => {});
    }
    return;
  }
  const url = takeableUrl(link, location);
  if (!url) return;
  if (link.dataset.transition !== "none") {
    void loadMotion().catch(() => {});
  }
  clearTimeout(intentTimer);
  const touched = event.type === "touchstart";
  intentTimer = setTimeout(() => {
    if (touched || link.matches(":hover") || document.activeElement === link) {
      warm(link, url);
    }
  }, INTENT_DELAY);
}

function warm(link: HTMLAnchorElement, url: URL) {
  if (runningVisit() || !engineReady()) return;
  if (link.dataset.prefetch === "none" || saveData()) return;
  const href = `${url.pathname}${url.search}`;
  if (!warmed.has(href)) {
    warmed.add(href);
    prefetch(href);
  }
  const picture = link.dataset.picture;
  if (picture && !warmed.has(picture)) {
    warmed.add(picture);
    const image = new Image();
    image.decoding = "async";
    image.src = picture;
  }
}

const saveData = () =>
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
    ?.saveData === true;
