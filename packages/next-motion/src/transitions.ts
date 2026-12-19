import type { gsap as Gsap } from "gsap";
import { motionConfig } from "./config";
import { EASE } from "./ease";
import type { Visit } from "./engine";
import { GHOST_EDGE, type Ghost } from "./ghost";
import type { Played } from "./page";
import type { Direction, VisitKind } from "./state";

export type TransitionContext = {
  visit: Visit;
  gsap: typeof Gsap;
  trigger: { el?: Element; rect?: DOMRect };
  from: HTMLElement | null;
  ghost: Ghost | null;
  to: HTMLElement | null;
  left: unknown;
  reducedMotion: boolean;
  firstVisit: boolean;
  signal: AbortSignal;
  revealAt: (seconds: number) => void;
  progress: () => number;
};

export type Transition = {
  name: string;
  mode: "overlap" | "hold" | "cut";
  ownsWait?: boolean;
  once?: (ctx: TransitionContext) => Played;
  leave?: (ctx: TransitionContext) => Played;
  enter?: (ctx: TransitionContext) => Played;
};

export const defineTransition = (transition: Transition) => transition;

const FADE_DURATION = 0.28;
const EDGE_DURATION = 0.9;
const LIFT_DURATION = 0.7;
const SHADE = 0.7;

export const fade = defineTransition({
  name: "fade",
  mode: "overlap",
  enter: ({ gsap, ghost }) => {
    if (!ghost) return;
    return gsap.to(ghost.root, {
      opacity: 0,
      duration: FADE_DURATION,
      ease: EASE.arrive,
    });
  },
});

export const edge = defineTransition({
  name: "edge",
  mode: "overlap",
  enter: ({ gsap, ghost, visit }) => {
    if (!ghost) return;
    return uncover(gsap, ghost, visit.direction !== "back");
  },
});

function uncover(gsap: typeof Gsap, ghost: Ghost, up: boolean) {
  const screen = innerHeight;
  const band = { top: 0, bottom: screen };
  return gsap
    .timeline()
    .to(
      band,
      {
        [up ? "bottom" : "top"]: up ? 0 : screen,
        duration: EDGE_DURATION,
        ease: EASE.move,
        onUpdate: () => ghost.band(band.top, band.bottom),
      },
      0,
    )
    .to(
      ghost.shade,
      { opacity: SHADE, duration: EDGE_DURATION, ease: EASE.arrive },
      0,
    );
}

export const lift = defineTransition({
  name: "lift",
  mode: "hold",
  leave: ({ gsap, from }) => {
    if (!from) return;
    const top = from.getBoundingClientRect().top;
    const above = (y: number) =>
      `polygon(${-GHOST_EDGE}px ${-GHOST_EDGE}px, ${GHOST_EDGE}px ${-GHOST_EDGE}px, ${GHOST_EDGE}px ${y - top}px, ${-GHOST_EDGE}px ${y - top}px)`;
    return gsap.fromTo(
      from,
      { clipPath: above(innerHeight) },
      { clipPath: above(0), duration: LIFT_DURATION, ease: EASE.move },
    );
  },
  enter: ({ gsap, ghost }) => (ghost ? uncover(gsap, ghost, true) : undefined),
});

export const none = defineTransition({ name: "none", mode: "cut" });

export const BUILT_IN_TRANSITIONS: readonly Transition[] = [
  fade,
  edge,
  lift,
  none,
];

export type Pattern = string | RegExp | readonly (string | RegExp)[];

export type RuleContext = {
  from: URL | null;
  to: URL;
  kind: VisitKind;
  direction: Direction;
  trigger?: Element;
};

export type Rule = {
  name: string;
  label?: string;
  from?: Pattern;
  to?: Pattern;
  kind?: VisitKind | readonly VisitKind[];
  direction?: Direction;
  when?: (ctx: RuleContext) => boolean;
};

export function matchesPattern(pattern: Pattern, path: string): boolean {
  if (typeof pattern === "string") {
    const want = pattern.split("/").filter(Boolean);
    const have = path.split("/").filter(Boolean);
    for (let i = 0; i < want.length; i++) {
      const segment = want[i];
      if (/^\[\[\.\.\..+\]\]$/.test(segment)) return true;
      if (have[i] === undefined) return false;
      if (/^\[\.\.\..+\]$/.test(segment)) return true;
      if (/^\[.+\]$/.test(segment)) continue;
      if (segment !== have[i]) return false;
    }
    return have.length === want.length;
  }
  if (pattern instanceof RegExp) return pattern.test(path);
  return pattern.some((one) => matchesPattern(one, path));
}

function ruleMatches(rule: Rule, ctx: RuleContext): boolean {
  if (rule.kind) {
    const kinds: readonly VisitKind[] =
      typeof rule.kind === "string" ? [rule.kind] : rule.kind;
    if (!kinds.includes(ctx.kind)) return false;
  }
  if (rule.direction && rule.direction !== ctx.direction) return false;
  if (rule.from) {
    if (!ctx.from || !matchesPattern(rule.from, ctx.from.pathname)) {
      return false;
    }
  }
  if (rule.to && !matchesPattern(rule.to, ctx.to.pathname)) return false;
  return rule.when ? rule.when(ctx) : true;
}

export type Choice = { transition: Transition; rule: string };

function resolvedTransitions(): readonly Transition[] {
  const custom = motionConfig().transitions;
  if (!custom.length) return BUILT_IN_TRANSITIONS;
  const byName = new Map<string, Transition>();
  for (const t of BUILT_IN_TRANSITIONS) byName.set(t.name, t);
  for (const t of custom) byName.set(t.name, t);
  return [...byName.values()];
}

function resolvedDefault(transitions: readonly Transition[]): Transition {
  const configured = motionConfig().defaultTransition;
  if (!configured) return fade;
  if (typeof configured === "string") {
    const found = transitions.find((t) => t.name === configured);
    if (found) return found;
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `No default transition named "${configured}": using "fade".`,
      );
    }
    return fade;
  }
  return configured;
}

export function pickTransition(
  ctx: RuleContext & { linkName?: string | null },
  rules?: readonly Rule[],
  transitions?: readonly Transition[],
  fallback?: Transition,
): Choice {
  const activeTransitions = transitions ?? resolvedTransitions();
  const activeRules = rules ?? motionConfig().rules;
  const activeFallback = fallback ?? resolvedDefault(activeTransitions);

  const byName = (name: string, rule: string): Choice => {
    const transition = activeTransitions.find((t) => t.name === name);
    if (transition) return { transition, rule };
    if (process.env.NODE_ENV !== "production") {
      console.warn(`No transition named "${name}": using the default.`);
    }
    return { transition: activeFallback, rule: `${rule} (unknown, default)` };
  };
  if (ctx.linkName && ctx.kind !== "traverse") {
    return byName(ctx.linkName, `link: ${ctx.linkName}`);
  }
  const index = activeRules.findIndex((rule) => ruleMatches(rule, ctx));
  if (index !== -1) {
    const rule = activeRules[index];
    return byName(rule.name, rule.label ?? `rule ${index + 1}: ${rule.name}`);
  }
  return { transition: activeFallback, rule: "default" };
}
