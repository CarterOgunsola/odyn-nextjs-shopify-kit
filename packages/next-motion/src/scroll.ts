import { isShown } from "./page";

const STORAGE_KEY = "motion:scroll";
const LIMIT = 100;

type NavigationLike = { currentEntry?: { key: string } | null } | undefined;

const scrollSyncListeners = new Set<() => void>();

export function registerScrollSync(listener: () => void): () => void {
  scrollSyncListeners.add(listener);
  return () => {
    scrollSyncListeners.delete(listener);
  };
}

function notifyScrollSync() {
  for (const listener of scrollSyncListeners) listener();
}

export function entryKey(
  navigation: NavigationLike,
  location: Pick<Location, "pathname" | "search">,
): string {
  return (
    navigation?.currentEntry?.key ??
    `url:${location.pathname}${location.search}`
  );
}

export const currentEntryKey = () =>
  entryKey(
    (window as Window & { navigation?: NavigationLike }).navigation,
    location,
  );

type Store = Pick<Storage, "getItem" | "setItem">;

function isScrollEntry(item: unknown): item is [string, number] {
  return (
    Array.isArray(item) &&
    item.length === 2 &&
    typeof item[0] === "string" &&
    typeof item[1] === "number" &&
    Number.isFinite(item[1])
  );
}

function read(store: Store): [string, number][] {
  try {
    const parsed: unknown = JSON.parse(store.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isScrollEntry);
  } catch {
    return [];
  }
}

export function remember(store: Store, key: string, y: number) {
  const entries = read(store).filter(([k]) => k !== key);
  entries.push([key, Math.max(0, Math.round(y))]);
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(entries.slice(-LIMIT)));
  } catch {}
}

export function recall(store: Store, key: string): number | null {
  return read(store).find(([k]) => k === key)?.[1] ?? null;
}

const session = (): Store | null => {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
};

export function rememberScroll(key: string, y = scrollY) {
  const store = session();
  if (store) remember(store, key, y);
}

export function recallScroll(key: string): number | null {
  const store = session();
  return store ? recall(store, key) : null;
}

export function scrollToY(y: number) {
  window.scrollTo({ top: y, left: 0, behavior: "instant" });
  notifyScrollSync();
}

export function hashTarget(
  page: ParentNode | null,
  hash: string,
): HTMLElement | null {
  let id: string;
  try {
    id = decodeURIComponent(hash.replace(/^#/, ""));
  } catch {
    return null;
  }
  if (!id) return null;
  const escaped = escapeSelector(id);
  const selector = `[id="${escaped}"], [name="${escaped}"]`;
  for (const root of [page, document]) {
    for (const element of root?.querySelectorAll<HTMLElement>(selector) ?? []) {
      if (!element.closest("[data-ghost]") && isShown(element)) return element;
    }
  }
  return null;
}

function escapeSelector(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/(["\\])/g, "\\$1");
}

export function scrollToTarget(target: HTMLElement) {
  target.scrollIntoView({ block: "start", behavior: "instant" });
  notifyScrollSync();
}

export function watchScroll(key: () => string, atRest: () => boolean) {
  let timer = 0;
  const save = () => {
    if (atRest()) rememberScroll(key());
  };
  const onScroll = () => {
    clearTimeout(timer);
    timer = window.setTimeout(save, 150);
  };
  const event = "onscrollend" in window ? "scrollend" : "scroll";
  const listener = event === "scrollend" ? save : onScroll;
  addEventListener(event, listener, { passive: true });
  return () => {
    clearTimeout(timer);
    removeEventListener(event, listener);
  };
}
