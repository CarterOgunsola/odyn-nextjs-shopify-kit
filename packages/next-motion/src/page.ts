"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";
import type { gsap as Gsap } from "gsap";
import type { Visit } from "./engine";

export function isShown(element: Element): boolean {
  if (typeof element.checkVisibility === "function") {
    return element.checkVisibility();
  }
  for (let at: Element | null = element; at; at = at.parentElement) {
    if (at instanceof HTMLElement && at.style.display === "none") return false;
  }
  return true;
}

export function shownPage(): HTMLElement | null {
  for (const page of document.querySelectorAll<HTMLElement>(
    "main [data-page]",
  )) {
    if (!page.closest("[data-ghost]") && isShown(page)) return page;
  }
  return null;
}

export function shownIn(
  page: ParentNode,
  selector: string,
): HTMLElement | null {
  for (const element of page.querySelectorAll<HTMLElement>(selector)) {
    if (isShown(element)) return element;
  }
  return null;
}

export type PageContext = {
  visit: Visit;
  gsap: typeof Gsap;
  reducedMotion: boolean;
  firstVisit: boolean;
  signal: AbortSignal;
};

export type Played = gsap.core.Animation | null | void | undefined;

export type Part = {
  element: HTMLElement;
  play: (ctx: PageContext) => Played;
  revert?: () => void;
};

export const enters = new Set<Part>();
export const leaves = new Set<Part>();

function usePart(
  registry: Set<Part>,
  ref: RefObject<HTMLElement | null>,
  play: (ctx: PageContext) => Played,
  onAdd?: (part: Part) => void,
) {
  const latest = useRef(play);
  useLayoutEffect(() => {
    latest.current = play;
  });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const part: Part = { element, play: (ctx) => latest.current(ctx) };
    registry.add(part);
    onAdd?.(part);
    return () => {
      registry.delete(part);
      part.revert?.();
      part.revert = undefined;
    };
  }, [registry, ref, onAdd]);
}

let onEnterAdded: ((part: Part) => void) | undefined;

export function whenEnterAdded(listener: (part: Part) => void) {
  onEnterAdded = listener;
}

const addedEnter = (part: Part) => onEnterAdded?.(part);

export function usePageEnter(
  ref: RefObject<HTMLElement | null>,
  play: (ctx: PageContext) => Played,
) {
  usePart(enters, ref, play, addedEnter);
}

export function usePageLeave(
  ref: RefObject<HTMLElement | null>,
  play: (ctx: PageContext) => Played,
) {
  usePart(leaves, ref, play);
}
