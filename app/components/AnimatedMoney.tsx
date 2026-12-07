"use client";
import { useEffect, useRef, useState } from "react";
import { money } from "./workspace-types";
export function AnimatedMoney({
  value,
  currency,
}: {
  value: number;
  currency: string;
}) {
  const [display, setDisplay] = useState(value);
  const previous = useRef(value);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(value);
      previous.current = value;
      return;
    }
    const from = previous.current;
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / 400);
      const current = Math.round(
        from + (value - from) * (1 - Math.pow(1 - progress, 3)),
      );
      previous.current = current;
      setDisplay(current);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return (
    <span className="numeric" aria-label={money(value, currency)}>
      <span aria-hidden="true">{money(display, currency)}</span>
    </span>
  );
}
