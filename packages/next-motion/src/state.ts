"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

export type Phase =
  "loading" | "leaving" | "pending" | "holding" | "entering" | "idle";

export type VisitKind = "initial" | "push" | "replace" | "traverse";
export type Direction = "forward" | "back" | "none";

export type VisitState = {
  id: number;
  kind: VisitKind;
  direction: Direction;
  from: string;
  to: string;
  phase: Phase;
  transition: string;
  mode: "overlap" | "hold" | "cut";
  rule?: string;
};

export type MotionSnapshot = {
  visit: VisitState | null;
  heldPath: string | null;
  load: { real: number; shown: number };
};

const INITIAL_SNAPSHOT: MotionSnapshot = {
  visit: null,
  heldPath: null,
  load: { real: 0, shown: 0 },
};

let snapshot: MotionSnapshot = INITIAL_SNAPSHOT;
const listeners = new Set<() => void>();

export function setMotionState(next: Partial<MotionSnapshot>) {
  snapshot = { ...snapshot, ...next };
  for (const listener of listeners) listener();
}

export const motionState = () => snapshot;

export function subscribeMotionState(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useMotionState(): MotionSnapshot {
  return useSyncExternalStore(
    subscribeMotionState,
    motionState,
    () => INITIAL_SNAPSHOT,
  );
}

export function useVisit(): VisitState | null {
  return useSyncExternalStore(
    subscribeMotionState,
    () => snapshot.visit,
    () => null,
  );
}

export function useShownPath(): string {
  const pathname = usePathname();
  const held = useSyncExternalStore(
    subscribeMotionState,
    () => snapshot.heldPath,
    () => null,
  );
  return held ?? pathname;
}
