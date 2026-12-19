import { shownIn } from "./page";
import { hashTarget } from "./scroll";

export function focusAfterReveal({
  page,
  kind,
  hash,
  startedOn,
}: {
  page: HTMLElement | null;
  kind: "push" | "replace" | "traverse";
  hash: string;
  startedOn: Element | null;
}): HTMLElement | null {
  const active = document.activeElement;
  if (movedDuringVisit(active, startedOn)) return null;
  if (kind === "traverse") {
    if (active instanceof HTMLElement && active !== document.body) {
      active.blur();
    }
    return null;
  }
  if (!page) return null;
  const target =
    hashTarget(page, hash) ??
    shownIn(page, "[autofocus]") ??
    shownIn(page, "h1");
  if (target) focusQuietly(target);
  return target;
}

export function keepFocus(target: HTMLElement | null) {
  if (target?.isConnected && document.activeElement === document.body) {
    focusQuietly(target);
  }
}

function startedInClosedDialog(startedOn: Element | null): boolean {
  if (!startedOn) return false;
  if (!startedOn.isConnected) return true;
  return startedOn.closest("dialog:not([open])") !== null;
}

function movedDuringVisit(active: Element | null, startedOn: Element | null) {
  if (startedInClosedDialog(startedOn)) return false;
  return (
    active !== null &&
    active !== document.body &&
    active !== startedOn &&
    active.isConnected &&
    !active.closest("[data-ghost]") &&
    !(active instanceof HTMLElement && active.inert)
  );
}

export function focusQuietly(element: HTMLElement) {
  if (!element.hasAttribute("tabindex")) {
    element.setAttribute("tabindex", "-1");
    element.addEventListener(
      "blur",
      () => element.removeAttribute("tabindex"),
      { once: true },
    );
  }
  element.focus({ preventScroll: true });
}
