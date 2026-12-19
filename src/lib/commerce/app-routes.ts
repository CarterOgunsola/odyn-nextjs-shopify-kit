const PAGES = [
  /^\/$/,
  /^\/(shop|search|cart|cookies|privacy|terms|privacy-choices)$/,
  /^\/(products|collections|policies)\/[^/]+$/,
  /^\/account(\/orders(\/[^/]+)?|\/profile|\/addresses)?$/,
];

const HANDLERS = [
  /^\/cart\/(checkout|buy-now)$/,
  /^\/account\/link-cart$/,
  /^\/discount\/[^/]+$/,
  /^\/api\//,
  /^\/sitemap-shop(\.xml|\/[^/]+\/[^/]+)$/,
  /^\/(robots\.txt|sitemap\.xml|favicon\.ico|llms\.txt)$/,
  /^\/md\/[^/]+\/[^/]+$/,
  /^\/_next\//,
];

const ROUTES = [...PAGES, ...HANDLERS];

const normalize = (pathname: string) =>
  pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;

export function isAppRoute(pathname: string): boolean {
  const path = normalize(pathname);
  return ROUTES.some((route) => route.test(path));
}

export function isPageRoute(pathname: string): boolean {
  const path = normalize(pathname);
  return PAGES.some((route) => route.test(path));
}
