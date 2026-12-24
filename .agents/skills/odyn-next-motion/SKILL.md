---
name: odyn-next-motion
description: "Wire and author Next.js 16 + React 19 <Activity> page transitions, ghost DOM freezes, streaming holds, scroll/focus restoration, and optional React-safe reveals with @odyn/next-motion. Use whenever adding or debugging page transitions in a Next.js App Router project."
---

# `@odyn/next-motion` Procedure

Walk this procedure in order when wiring or editing page transitions in a Next.js 16 App Router app. Every rule carries its failure mode.

## 1. Transition Mode Decision Tree

```
What should happen between leaving page A and entering page B?
├── Instant cut (no animation, reduced motion, or browser swipe-back)
│   └── `mode: "cut"` (`none`)
├── Live page A must animate out before React commits page B
│   └── `mode: "hold"` (`lift` or custom `leave` + `enter`, uses React 19 async `startTransition`)
└── Freeze page A as a zero-flicker DOM ghost while Next.js streams page B underneath, then reveal B
    └── `mode: "overlap"` (`fade` or `edge` or custom `enter`)
```

Always default to `mode: "overlap"` (`fade` or `edge`). Use `mode: "hold"` only when the leaving DOM must animate live before page B commits, because `hold` blocks route commit until `leave` finishes.

```
Need per-page or scroll-triggered motion on top of route transitions?
├── Route-specific enter/leave choreography tied to a component ref
│   └── `usePageEnter(ref, play)` / `usePageLeave(ref, play)` from `@odyn/next-motion`
├── Attribute-driven masked text and rule reveals (`[data-reveal]`)
│   └── Call `enableReveal()` from `@odyn/next-motion/reveal` + `<Lines />` from `@odyn/next-motion/lines`
├── Active nav indicator that stays on page A while its ghost still covers the screen
│   └── `useShownPath()` inside `<Suspense>`
└── Custom per-link transition override or hero image warm-up
    └── `<MotionLink transition="edge" picture="/hero.webp" />` from `@odyn/next-motion/react`
```

## 2. Subpath Map

- `@odyn/next-motion/head-script`: `MOTION_HEAD_SCRIPT` (server-safe string; zero client imports; import in Server Component `layout.tsx`).
- `@odyn/next-motion`: `configureMotion`, `catchNavigations`, `routerStarted`, `visit`, `defineTransition`, `fade`, `edge`, `lift`, `none`, `EASE`, `defaultIsPageRoute`, `paintable`, `shareOnePage`, `hold`, `useHold`, `trackLoad`, `addLoader`, `useLoadProgress`, `usePageEnter`, `usePageLeave`, `useMotionState`, `useVisit`, `useShownPath`, `motionState`, `subscribeMotionState`.
- `@odyn/next-motion/react`: `<MotionStage />`, `<MotionLink />`, `<Hold />` (`"use client"`).
- `@odyn/next-motion/smooth`: `enableSmooth(() => import("lenis"))`, `startSmooth`, `syncSmooth`, `smoothScroll` (opt-in Lenis + GSAP ticker bridge).
- `@odyn/next-motion/reveal`: `enableReveal`, `configureReveal` (opt-in React-hydration-safe `[data-reveal]` runner).
- `@odyn/next-motion/lines`: `<Lines />` (`"use client"`, ResizeObserver + font-load word-to-line splitter).
- `@odyn/next-motion/styles.css`: `[data-enter]` / `[data-reveal]` 4s fallback keyframes, `[data-reveal-lines]` block layout, and `[data-page][aria-busy="true"]` opacity guard.

## 3. Mandatory App Router Wiring (6 Touchpoints)

1. **`next.config.ts`**: Add `transpilePackages: ["@odyn/next-motion"]` when consuming `@odyn/next-motion` from a workspace `packages/` folder so Turbopack and OpenNext compile raw `.ts`/`.tsx` exports.
2. **`src/app/template.tsx` + `<main>` in `src/app/layout.tsx`**:
   - Wrap `{children}` in `<main>{children}</main>` inside `layout.tsx`, and wrap `{children}` in `<div data-page="">{children}</div>` inside `src/app/template.tsx`.
   - `shownPage()` queries `main [data-page]` and filters out hidden React 19 `<Activity>` routes (`display: none !important`) and `[data-ghost]` clones. Missing either `<main>` or `[data-page]` makes `shownPage()` return `null`, breaking ghosts, focus restoration, and reveals.
   - Mark any persistent fixed background layer outside `<main>` with `data-ground=""` if you want `ghost.backdrop` to clone it behind frozen pages.
3. **`src/app/layout.tsx`**:
   - Put `suppressHydrationWarning` on `<html>` because `MOTION_HEAD_SCRIPT` writes `data-motion`, `data-phase`, `data-visit`, and `data-reload` before hydration.
   - Inject `<head><script dangerouslySetInnerHTML={{ __html: MOTION_HEAD_SCRIPT }} /></head>` importing strictly from `@odyn/next-motion/head-script` (never from the `"use client"` root barrel).
   - Render `<Suspense fallback={null}><MotionStage /></Suspense>` inside `<body>` (`MotionStage` calls `useRouter` + `usePathname`, which throws a build error outside `<Suspense>` when `cacheComponents: true`).
4. **`src/instrumentation-client.ts`**:
   - Always call `configureMotion({ isPageRoute, defaultTransition, ... })` before `catchNavigations()` so route filtering and transition selection are active before any early hover or click event fires.
   - Export `export const onRouterTransitionStart = routerStarted;` so programmatic `router.push()`, `router.replace()`, and browser back/forward traversals enter the same state machine as link clicks.
5. **`src/app/globals.css`**: Import `@odyn/next-motion/styles.css` unlayered and after any unlayered reset or scaffold stylesheet. Its `[data-page][aria-busy="true"] { opacity: 1; transition: none; }` rule prevents scaffold `[aria-busy="true"]` dimming from flashing on route reveal.
6. **Route-handler exclusion (`isPageRoute`)**: `defaultIsPageRoute` already excludes `/_next/*`, `/api/*`, and file-extension paths (`/robots.txt`, `/sitemap.xml`), but it cannot know custom extensionless route handlers. Always pass an explicit `isPageRoute(pathname)` returning `false` for redirect, checkout, or webhook route handlers (e.g., `/cart/checkout`, `/cart/buy-now`, `/discount/*`), because intercepting a route handler with `router.push` hangs the transition instead of letting the server redirect.

## 4. Performance, Hydration & Accessibility Rules

1. **Never statically import `gsap` or `lenis` on first load.** Leave the initial visit's `once` hook unset unless you explicitly budget GSAP (~25 to 30 KB gzip) into first-load JS. When `once` is omitted and no `[data-reveal]` / `usePageEnter` runs on load, `engine.ts` skips `loadMotion()` until the user hovers or clicks a page link, keeping first-load JS delta under ~6 KB compressed.
2. **Never import `@odyn/reveal` (the Astro DOM package) inside React trees.** `@odyn/reveal`'s `LineSplit` mutates `innerHTML` imperatively, which corrupts React hydration and `<Activity>` reconciliation. Use `@odyn/next-motion/reveal` + `@odyn/next-motion/lines` instead.
3. **Pass `() => import("lenis")` to `enableSmooth` only in apps that install `lenis`.** Because `smooth.ts` does not import `"lenis"` directly, host repos without `lenis` typecheck and bundle cleanly under Next.js / Turbopack even when `tsconfig.json` includes `packages/**`.
4. **Never use `new Function` or `eval` in transitions or head scripts.** Strict production CSP blocks `'unsafe-eval'`.
5. **Always place modal/drawer scroll locks (`overflow: hidden` or `overflow-y: clip`) on `html`, never only `body`.** `smooth.ts` inspects `getComputedStyle(document.documentElement).overflowY` to pause Lenis wheel scrolling without `.lenis-stopped` overrides.
6. **Register WebGL canvases with `paintable(canvas, painter)`.** WebGL canvases with `preserveDrawingBuffer: false` draw blank when cloned into a ghost; `paintable()` paints the current frame into the ghost snapshot.
7. **Hold streaming regions with `<Hold />` inside `<Suspense fallback={<Hold />}>`.** The ghost stays up (capped at `caps.holds`, default `4000ms`) until the suspended boundary resolves so users never see skeleton flashes between transitions.

## 5. Ship Checklist

1. Run `pnpm gate:build` (format, lint, typecheck, unit tests and the production build).
2. Verify no-JS content visibility, zero CSP `securitypolicyviolation` events, modal scroll locks, and first-load JS bundle budgets stay within limits.
