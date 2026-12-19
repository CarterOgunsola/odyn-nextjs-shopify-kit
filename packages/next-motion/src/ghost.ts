import { motionConfig } from "./config";
import { isShown, shownPage } from "./page";

export const GHOST_Z = 900;
export const GHOST_EDGE = 99999;

type Painter = (into: CanvasRenderingContext2D) => void;
const painters = new WeakMap<Element, Painter>();

export function paintable(
  element: HTMLCanvasElement | HTMLVideoElement,
  paint: Painter,
) {
  painters.set(element, paint);
  return () => {
    painters.delete(element);
  };
}

export type Ghost = {
  root: HTMLElement;
  parts: HTMLElement[];
  backdrop: HTMLElement;
  shade: HTMLElement;
  page: HTMLElement | null;
  band: (top: number, bottom: number) => void;
  linkAt: (x: number, y: number) => HTMLAnchorElement | null;
  remove: () => void;
};

const SKIP = new Set([
  "SCRIPT",
  "STYLE",
  "TEMPLATE",
  "NOSCRIPT",
  "LINK",
  "DIALOG",
]);
const FAR = 1;
const FAR_DEPTH = 4;
const HOVER_LIMIT = 60;
const HOVER_STYLES = [
  "opacity",
  "visibility",
  "color",
  "background-color",
  "text-decoration-color",
  "transform",
] as const;
const BODY_CHILD_STYLES = [
  "display",
  "flex-direction",
  "align-items",
  "justify-content",
  "gap",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-top-width",
  "border-top-style",
  "border-top-color",
  "border-right-width",
  "border-right-style",
  "border-right-color",
  "border-bottom-width",
  "border-bottom-style",
  "border-bottom-color",
  "border-left-width",
  "border-left-style",
  "border-left-color",
  "color",
  "background-color",
  "font-size",
  "line-height",
] as const;

function resolveBackdropColor(): string {
  const configured = motionConfig().backdropColor;
  if (configured) return configured;
  for (const element of [document.body, document.documentElement]) {
    if (!element) continue;
    const bg = getComputedStyle(element).backgroundColor;
    if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") return bg;
  }
  return "var(--motion-backdrop, Canvas)";
}

function resolveShadeColor(): string {
  return motionConfig().shadeColor ?? "var(--motion-shade, #000)";
}

function scrolledParts(): HTMLElement[] {
  return [...document.body.children].filter(
    (element): element is HTMLElement => {
      if (!(element instanceof HTMLElement) || SKIP.has(element.tagName)) {
        return false;
      }
      if (element.hasAttribute("data-ghost")) return false;
      if (!isShown(element)) return false;
      const { position } = getComputedStyle(element);
      return position !== "fixed" && position !== "sticky";
    },
  );
}

type Copying = {
  screen: number;
  hovered: Set<Element>;
  livePage: HTMLElement | null;
  pageCopy: HTMLElement | null;
  backdropColor: string;
};

export function freeze(): Ghost {
  const screen = innerHeight;
  const backdropColor = resolveBackdropColor();
  const copying: Copying = {
    screen,
    hovered: new Set(
      [...document.querySelectorAll(":hover")].filter(
        (element) => element.getElementsByTagName("*").length < HOVER_LIMIT,
      ),
    ),
    livePage: shownPage(),
    pageCopy: null,
    backdropColor,
  };

  const root = layer();
  const backdrop = layer();
  backdrop.style.background = backdropColor;
  const ground = document.querySelector("[data-ground]");
  const groundCopy = ground && copyNode(ground, copying, 0, false);
  if (groundCopy) backdrop.append(groundCopy);

  const parts: HTMLElement[] = [];
  const entries: { element: HTMLElement; top: number }[] = [
    { element: backdrop, top: 0 },
  ];
  for (const source of scrolledParts()) {
    const rect = source.getBoundingClientRect();
    if (rect.width === 0 || rect.bottom <= 0 || rect.top >= screen) continue;
    const copy = copyNode(source, copying, 0, false) as HTMLElement | null;
    if (!copy) continue;
    preserveBodyChildLook(source, copy);
    Object.assign(copy.style, {
      position: "fixed",
      top: `${rect.top}px`,
      left: `${rect.left}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      margin: "0",
      boxSizing: "border-box",
      zIndex: String(GHOST_Z),
      pointerEvents: "none",
    });
    seal(copy);
    entries.push({ element: copy, top: rect.top });
    parts.push(copy);
  }
  const shade = layer();
  shade.style.background = resolveShadeColor();
  shade.style.opacity = "0";
  entries.push({ element: shade, top: 0 });

  const band = (top: number, bottom: number) => {
    for (const entry of entries) {
      const a = top - entry.top;
      const b = bottom - entry.top;
      entry.element.style.clipPath = `polygon(${-GHOST_EDGE}px ${a}px, ${GHOST_EDGE}px ${a}px, ${GHOST_EDGE}px ${b}px, ${-GHOST_EDGE}px ${b}px)`;
    }
  };
  band(0, screen);
  root.append(backdrop, ...parts, shade);
  document.body.append(root);

  return {
    root,
    parts,
    backdrop,
    shade,
    page: copying.pageCopy,
    band,
    linkAt: (x, y) => {
      for (const part of parts) {
        for (const link of part.querySelectorAll<HTMLAnchorElement>(
          "a[href]",
        )) {
          if (!isShown(link)) continue;
          const rect = link.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) continue;
          if (
            x >= rect.left &&
            x <= rect.right &&
            y >= rect.top &&
            y <= rect.bottom
          ) {
            return link;
          }
        }
      }
      return null;
    },
    remove: () => {
      root.remove();
    },
  };
}

function preserveBodyChildLook(source: HTMLElement, copy: HTMLElement) {
  const style = getComputedStyle(source);
  for (const property of BODY_CHILD_STYLES) {
    const value = style.getPropertyValue(property);
    if (value) copy.style.setProperty(property, value);
  }
}

function layer() {
  const element = document.createElement("div");
  element.style.cssText = `position:fixed;inset:0;z-index:${GHOST_Z};pointer-events:none`;
  seal(element);
  return element;
}

function seal(element: HTMLElement) {
  element.dataset.ghost = "";
  element.inert = true;
  element.setAttribute("aria-hidden", "true");
}

function copyNode(
  node: Node,
  copying: Copying,
  depth: number,
  hovered: boolean,
): Node | null {
  if (!(node instanceof Element)) {
    return node.nodeType === Node.TEXT_NODE ? node.cloneNode(false) : null;
  }
  if (SKIP.has(node.tagName) && depth > 0) return null;
  if (
    node instanceof HTMLElement &&
    (node.hidden || node.style.display === "none")
  ) {
    return null;
  }
  if (node instanceof HTMLIFrameElement) {
    return box(node, copying.backdropColor);
  }
  if (node instanceof HTMLVideoElement || node instanceof HTMLCanvasElement) {
    return paint(node);
  }
  if (node.tagName === "SOURCE" && node.parentElement?.tagName === "PICTURE") {
    return null;
  }

  const copy = node.cloneNode(false) as Element;
  clean(copy);
  if (node === copying.livePage) copying.pageCopy = copy as HTMLElement;
  const isHovered = hovered || copying.hovered.has(node);
  if (isHovered) keepLook(node, copy);
  if (node instanceof HTMLImageElement) pin(node, copy as HTMLImageElement);
  if (node instanceof HTMLElement && copy instanceof HTMLElement && depth > 0) {
    if (depth <= FAR_DEPTH && far(node, copying.screen)) {
      copy.style.height = `${node.getBoundingClientRect().height}px`;
      copy.style.boxSizing = "border-box";
      return copy;
    }
    if (getComputedStyle(node).position === "sticky") stick(node, copy);
  }

  for (const child of node.childNodes) {
    const twin = copyNode(child, copying, depth + 1, isHovered);
    if (twin) copy.append(twin);
  }
  if (node instanceof HTMLSelectElement) {
    (copy as HTMLSelectElement).selectedIndex = node.selectedIndex;
  } else if (node instanceof HTMLInputElement) {
    const input = copy as HTMLInputElement;
    input.value = node.value;
    input.checked = node.checked;
  } else if (node instanceof HTMLTextAreaElement) {
    (copy as HTMLTextAreaElement).value = node.value;
  }
  if (node.localName === "svg") renameInSvg(copy);
  return copy;
}

function clean(copy: Element) {
  if (copy instanceof SVGElement) return;
  copy.removeAttribute("id");
  copy.removeAttribute("name");
  copy.removeAttribute("autofocus");
}

function renameInSvg(svg: Element) {
  const renamed = new Map<string, string>();
  for (const element of [svg, ...svg.querySelectorAll("[id]")]) {
    const id = element.getAttribute("id");
    if (!id) continue;
    const next = `${id}--ghost`;
    renamed.set(id, next);
    element.setAttribute("id", next);
  }
  for (const element of [svg, ...svg.querySelectorAll("*")]) {
    element.removeAttribute("name");
    for (const attribute of [...element.attributes]) {
      let value = attribute.value;
      for (const [from, to] of renamed) {
        value = value
          .replaceAll(`url(#${from})`, `url(#${to})`)
          .replace(new RegExp(`^#${escapeRegex(from)}$`), `#${to}`);
      }
      if (value !== attribute.value) {
        element.setAttribute(attribute.name, value);
      }
    }
  }
}

const escapeRegex = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function pin(live: HTMLImageElement, copy: HTMLImageElement) {
  if (live.currentSrc) {
    copy.removeAttribute("srcset");
    copy.removeAttribute("sizes");
    copy.src = live.currentSrc;
  }
  copy.loading = "eager";
  copy.decoding = "sync";
}

function paint(live: HTMLCanvasElement | HTMLVideoElement): Element {
  const canvas = document.createElement("canvas");
  for (const { name, value } of live.attributes) {
    if (!/^(class|style|width|height|data-.*|aria-.*)$/.test(name)) continue;
    canvas.setAttribute(name, value);
  }
  const rect = live.getBoundingClientRect();
  if (live instanceof HTMLVideoElement) {
    canvas.width = live.videoWidth || Math.round(rect.width);
    canvas.height = live.videoHeight || Math.round(rect.height);
    if (!live.getAttribute("style")?.includes("width")) {
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
    }
  } else {
    canvas.width = live.width;
    canvas.height = live.height;
  }
  const into = canvas.getContext("2d");
  if (into) {
    const painter = painters.get(live);
    try {
      if (painter) painter(into);
      else if (!(live instanceof HTMLVideoElement) || live.readyState >= 2) {
        into.drawImage(live, 0, 0, canvas.width, canvas.height);
      }
    } catch {}
  }
  return canvas;
}

function box(live: HTMLElement, backdropColor: string): Element {
  const element = document.createElement("div");
  const className = live.getAttribute("class");
  if (className) element.setAttribute("class", className);
  const rect = live.getBoundingClientRect();
  element.style.cssText = `${live.getAttribute("style") ?? ""};width:${rect.width}px;height:${rect.height}px;background:${backdropColor}`;
  return element;
}

function far(element: HTMLElement, screen: number) {
  const rect = element.getBoundingClientRect();
  return (
    rect.height > 0 &&
    (rect.bottom < -screen * FAR || rect.top > screen * (1 + FAR))
  );
}

function stick(live: HTMLElement, copy: HTMLElement) {
  const rect = live.getBoundingClientRect();
  Object.assign(copy.style, {
    position: "fixed",
    top: `${rect.top}px`,
    left: `${rect.left}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    margin: "0",
    boxSizing: "border-box",
  });
}

function keepLook(live: Element, copy: Element) {
  if (!(copy instanceof HTMLElement || copy instanceof SVGElement)) return;
  const style = getComputedStyle(live);
  for (const property of HOVER_STYLES) {
    copy.style.setProperty(property, style.getPropertyValue(property));
  }
}
