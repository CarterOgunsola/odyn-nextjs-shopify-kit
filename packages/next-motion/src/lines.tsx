"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { groupLines } from "./reveal";

type Split = { key: string; lines: string[] };

const RISING_RETRY_MS = 120;

const rising = (element: Element) =>
  element.closest<HTMLElement>("[data-reveal]")?.dataset.revealed === "moving";

export function Lines({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0);
  const [fonts, setFonts] = useState(0);
  const [split, setSplit] = useState<Split | null>(null);
  const [measuring, setMeasuring] = useState(true);
  const [retry, setRetry] = useState(0);
  const key = `${width}|${fonts}|${text}`;

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const watcher = new ResizeObserver(() => setWidth(element.clientWidth));
    watcher.observe(element);
    const faces = document.fonts;
    const loaded = () => setFonts((count) => count + 1);
    faces?.addEventListener("loadingdone", loaded);
    return () => {
      watcher.disconnect();
      faces?.removeEventListener("loadingdone", loaded);
    };
  }, []);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element || measuring || split?.key === key) return;
    if (!rising(element)) {
      setMeasuring(true);
      return;
    }
    const later = setTimeout(
      () => setRetry((count) => count + 1),
      RISING_RETRY_MS,
    );
    return () => clearTimeout(later);
  }, [key, split, measuring, retry]);

  useLayoutEffect(() => {
    const element = box.current;
    if (!measuring || !element || element.clientWidth === 0) return;
    const words = [...element.querySelectorAll<HTMLElement>("[data-word]")];
    const measuredKey = `${element.clientWidth}|${fonts}|${text}`;
    setSplit({
      key: measuredKey,
      lines: groupLines(
        words.map((word) => ({
          text: word.textContent ?? "",
          top: word.offsetTop,
        })),
      ),
    });
    setMeasuring(false);
  }, [measuring, fonts, text]);

  return (
    <span ref={box} data-reveal-lines="" className={className}>
      {split && !measuring ? (
        split.lines.map((line, index) => (
          <span key={index} data-reveal-mask="">
            <span data-reveal-mover="">{line}</span>
          </span>
        ))
      ) : (
        <span data-reveal-mask="">
          <span data-reveal-mover="">
            {text
              .split(/\s+/)
              .filter(Boolean)
              .map((word, index) => (
                <span key={index}>
                  {index > 0 && " "}
                  <span data-word="">{word}</span>
                </span>
              ))}
          </span>
        </span>
      )}
    </span>
  );
}
