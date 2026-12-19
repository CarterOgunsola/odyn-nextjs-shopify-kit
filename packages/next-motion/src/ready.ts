"use client";

import { useLayoutEffect } from "react";
import { motionConfig } from "./config";
import { isShown } from "./page";

const held = new Set<Promise<void>>();
let counted = new Set<Promise<void>>();
let settled = 0;

export function hold(promise?: Promise<unknown>): () => void {
  let release = () => {};
  const done = new Promise<void>((resolve) => {
    release = resolve;
  });
  if (promise) void promise.then(release, release);
  held.add(done);
  counted.add(done);
  void done.then(() => {
    held.delete(done);
    if (counted.has(done)) settled++;
  });
  return release;
}

export const holdsReleased = () => Promise.all([...held]);

export const holdsSettled = () =>
  counted.size === 0 ? 1 : Math.min(1, settled / counted.size);

export function resetHolds() {
  counted = new Set(held);
  settled = 0;
}

export function useHold(promise: Promise<unknown> | null | undefined) {
  useLayoutEffect(() => (promise ? hold(promise) : undefined), [promise]);
}

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export const frame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

export async function fontsLoaded() {
  if (!document.fonts) return;
  const loading = [...document.fonts].filter(
    (face) => face.status === "loading",
  );
  await Promise.all(loading.map((face) => face.loaded.catch(() => {})));
}

export async function ready(page: HTMLElement | null, signal: AbortSignal) {
  const caps = motionConfig().caps;
  const until = performance.now() + caps.holds;
  for (;;) {
    await frame();
    await frame();
    if (signal.aborted) return;
    const left = until - performance.now();
    if (held.size === 0 || left <= 0) break;
    await Promise.race([Promise.all([...held]), wait(left)]);
  }
  await Promise.race([fontsLoaded(), wait(caps.fonts)]);
  if (signal.aborted || !page) return;
  await Promise.race([
    Promise.all(firstScreenPictures(page).map(decoded)),
    wait(caps.pictures),
  ]);
}

export function firstScreenPictures(page: ParentNode): HTMLImageElement[] {
  return [...page.querySelectorAll("img")].filter((image) => {
    const rect = image.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.bottom > 0 &&
      rect.top < innerHeight &&
      isShown(image)
    );
  });
}

const decoded = (image: HTMLImageElement) => image.decode().catch(() => {});
