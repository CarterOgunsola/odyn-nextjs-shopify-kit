"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import { motionConfig } from "./config";
import { motionState, setMotionState, subscribeMotionState } from "./state";

export const TASK_CAP = 8000;

export type Task = { weight: number; done: boolean };

const tasks: Task[] = [];
const late: Promise<unknown>[] = [];
let counting = false;
let over = false;

export function trackLoad(
  task: Promise<unknown> | (() => Promise<unknown>),
  weight = 1,
): void {
  if (typeof window === "undefined" || over) return;
  const promise = Promise.race([
    Promise.resolve()
      .then(typeof task === "function" ? task : () => task)
      .catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, TASK_CAP)),
  ]);
  if (counting) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        "trackLoad after the count started: waited for, not counted.",
      );
    }
    late.push(promise);
    return;
  }
  const entry: Task = { weight: Math.max(0, weight), done: false };
  tasks.push(entry);
  void promise.then(() => {
    entry.done = true;
  });
}

export function realProgress(list: readonly Task[]): number {
  const total = list.reduce((sum, task) => sum + task.weight, 0);
  if (total === 0) return 1;
  const done = list.reduce(
    (sum, task) => sum + (task.done ? task.weight : 0),
    0,
  );
  return done / total;
}

export function shownProgress({
  real,
  elapsed,
  min,
}: {
  real: number;
  elapsed: number;
  min: number;
}): number {
  const paced = min > 0 ? Math.max(0, elapsed) / min : 1;
  return Math.max(0, Math.min(1, real, paced));
}

type Loader = { min: number; hold: number };
const loaders = new Set<Loader>();

export function addLoader(loader: Loader): () => void {
  loaders.add(loader);
  return () => {
    loaders.delete(loader);
  };
}

export function pacing(list: Iterable<Loader>): Loader {
  let min = 0;
  let hold = 0;
  for (const loader of list) {
    min = Math.max(min, loader.min);
    hold = Math.max(hold, loader.hold);
  }
  return { min, hold };
}

export function countLoad() {
  counting = true;
  const started = performance.now();
  let fullSince: number | null = null;
  let raf = 0;
  let finish = () => {};
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const tick = () => {
    const now = performance.now();
    const real = realProgress(tasks);
    const { min, hold } = pacing(loaders);
    const shown = shownProgress({
      real,
      elapsed: (now - started) / 1000,
      min,
    });
    if (shown >= 1) fullSince ??= now;
    const { load } = motionState();
    if (load.real !== real || load.shown !== shown) {
      setMotionState({ load: { real, shown } });
    }
    if (fullSince !== null && now - fullSince >= hold * 1000) {
      void Promise.all(late).then(() => {
        over = true;
        finish();
      });
      return;
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return {
    done,
    stop: () => {
      cancelAnimationFrame(raf);
      over = true;
      finish();
    },
  };
}

export function useLoadProgress({
  min = 0,
  hold = 0,
}: { min?: number; hold?: number } = {}): number {
  useLayoutEffect(() => addLoader({ min, hold }), [min, hold]);
  return useSyncExternalStore(subscribeMotionState, shownPercent, () => 0);
}

const shownPercent = () => Math.floor(motionState().load.shown * 100);

export const BAR = { delay: 500, beforeCommit: 0.6, committed: 0.95, tau: 3 };

export function barProgress({
  elapsed,
  committed,
  holds,
}: {
  elapsed: number;
  committed: boolean;
  holds: number;
}): number {
  const t = Math.max(0, elapsed);
  const creep = (BAR.beforeCommit * t) / (t + BAR.tau);
  if (!committed) return creep;
  const settled = Math.min(1, Math.max(0, holds));
  return Math.max(
    creep,
    BAR.beforeCommit + (BAR.committed - BAR.beforeCommit) * settled,
  );
}

export function progressBar(read: () => number) {
  const line = document.createElement("div");
  const barColor = motionConfig().barColor ?? "var(--motion-bar, currentColor)";
  line.setAttribute("aria-hidden", "true");
  line.dataset.progressBar = "";
  line.style.cssText = `position:fixed;top:0;left:0;right:0;height:2px;z-index:2147483000;pointer-events:none;background:${barColor};transform-origin:0 0;transform:scaleX(0)`;
  document.body.append(line);
  let value = 0;
  let raf = 0;
  const draw = () => {
    value = Math.max(value, read());
    line.style.transform = `scaleX(${value})`;
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
  return {
    done(cut = false) {
      cancelAnimationFrame(raf);
      if (cut) return line.remove();
      line.style.transition = "transform 0.2s, opacity 0.3s 0.2s";
      line.style.transitionTimingFunction = "cubic-bezier(0.23, 1, 0.32, 1)";
      line.style.transform = "scaleX(1)";
      line.style.opacity = "0";
      setTimeout(() => line.remove(), 600);
    },
  };
}
