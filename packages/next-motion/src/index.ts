"use client";

export {
  configureMotion,
  DEFAULT_CAPS,
  DEFAULT_SAFETY_MS,
  defaultIsPageRoute,
  motionConfig,
  onMotionLoaded,
  resetMotionConfig,
  type GsapModule,
  type MotionCaps,
  type MotionConfig,
  type MotionConfigInput,
  type RevealHook,
} from "./config";
export { EASE } from "./ease";
export {
  canAdvance,
  interruption,
  loadMotion,
  PHASES,
  routerStarted,
  runningVisit,
  shareOnePage,
  type Interruption,
  type RouterLike,
  type SharedPage,
  type Visit,
} from "./engine";
export { freeze, GHOST_Z, paintable, type Ghost } from "./ghost";
export {
  catchNavigations,
  isPlainClick,
  takeableUrl,
  visit,
  type VisitOptions,
} from "./navigation";
export {
  isShown,
  shownIn,
  shownPage,
  usePageEnter,
  usePageLeave,
  type PageContext,
  type Played,
} from "./page";
export { addLoader, trackLoad, useLoadProgress, type Task } from "./progress";
export { hold, useHold } from "./ready";
export {
  motionState,
  subscribeMotionState,
  useMotionState,
  useShownPath,
  useVisit,
  type Direction,
  type MotionSnapshot,
  type Phase,
  type VisitKind,
  type VisitState,
} from "./state";
export {
  BUILT_IN_TRANSITIONS,
  defineTransition,
  edge,
  fade,
  lift,
  matchesPattern,
  none,
  pickTransition,
  type Choice,
  type Pattern,
  type Rule,
  type RuleContext,
  type Transition,
  type TransitionContext,
} from "./transitions";
