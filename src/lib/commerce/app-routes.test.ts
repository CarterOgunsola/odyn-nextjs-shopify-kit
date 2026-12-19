import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { isAppRoute, isPageRoute } from "./app-routes";

const APP = join(import.meta.dirname, "../../app");

function discoverRoutes(dir = APP): { path: string; kind: "page" | "route" }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return discoverRoutes(full);
    if (!/^(page\.tsx|route\.ts)$/.test(entry.name)) return [];
    const segments = relative(APP, dir)
      .split(sep)
      .filter((s) => s && !/^\(.*\)$/.test(s))
      .map((s) => (s.startsWith("[") ? "sample-1" : s));
    return [
      {
        path: `/${segments.join("/")}`,
        kind: entry.name === "page.tsx" ? "page" : "route",
      },
    ];
  });
}

describe("isAppRoute", () => {
  it("knows every route in src/app", () => {
    const routes = discoverRoutes();
    expect(routes.length).toBeGreaterThan(20);
    for (const { path } of routes) expect(isAppRoute(path), path).toBe(true);
  });

  it.each([
    "/pages/old-faq",
    "/collections/test-apparel/products/test-tee-3-option",
    "/products/a/b",
    "/blogs/news/old-post",
  ])("doesn't claim %s", (path) => {
    expect(isAppRoute(path)).toBe(false);
  });
});

describe("isPageRoute", () => {
  it("claims every page.tsx and excludes every route.ts in src/app", () => {
    const routes = discoverRoutes();
    const pages = routes.filter((r) => r.kind === "page");
    const handlers = routes.filter((r) => r.kind === "route");
    expect(pages.length).toBeGreaterThan(10);
    expect(handlers.length).toBeGreaterThan(5);
    for (const { path } of pages) expect(isPageRoute(path), path).toBe(true);
    for (const { path } of handlers) {
      expect(isPageRoute(path), path).toBe(false);
    }
  });
});
