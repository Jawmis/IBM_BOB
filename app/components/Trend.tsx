"use client";
import { useEffect, useMemo, useState } from "react";
import { money } from "./workspace-types";
type Point = { date: string; caughtCents: number; recoveredCents: number };
export function Trend({
  points,
  currency,
}: {
  points: Point[];
  currency: string;
}) {
  const [range, setRange] = useState("ALL");
  const [hover, setHover] = useState<number | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);
  const data = useMemo(() => {
    if (!now) return points;
    const start = new Date(now);
    if (range === "YTD") start.setMonth(0, 1);
    else if (range !== "ALL")
      start.setMonth(now.getMonth() - Number(range.slice(0, -1)));
    return points.filter((p) => range === "ALL" || new Date(p.date) >= start);
  }, [points, range, now]);
  const max = Math.max(
    1,
    ...data.flatMap((p) => [p.caughtCents, p.recoveredCents]),
  );
  const width = 800;
  const height = 140;
  const x = (i: number) =>
    data.length <= 1 ? width / 2 : 10 + (i * (width - 20)) / (data.length - 1);
  const y = (n: number) => height - 15 - (n / max) * (height - 30);
  const path = (key: "caughtCents" | "recoveredCents") =>
    data.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p[key])}`).join(" ");
  return (
    <section
      className="trend"
      aria-label="Daily flagged signals and confirmed recovery activity"
    >
      <div className="trend-toolbar">
        <span className="muted">
          Daily activity · <span className="signal-dot coral" />
          Flagged signals <span className="signal-dot green" />
          Recovered
        </span>
        <div className="segmented" aria-label="Trend period">
          {["1M", "3M", "6M", "YTD", "ALL"].map((r) => (
            <button
              key={r}
              aria-pressed={range === r}
              className={range === r ? "selected" : ""}
              onClick={() => {
                setRange(r);
                setHover(null);
              }}
            >
              {r}
            </button>
          ))}
        </div>
      </div>
      {data.length ? (
        <>
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label="Daily finding and recovery amounts"
            onMouseLeave={() => setHover(null)}
          >
            {[0.25, 0.5, 0.75].map((n) => (
              <line
                key={n}
                x1="0"
                y1={height * n}
                x2={width}
                y2={height * n}
                className="chart-grid"
              />
            ))}
            <path
              d={path("caughtCents")}
              fill="none"
              className="chart-coral"
              strokeWidth="2"
            />
            <path
              d={path("recoveredCents")}
              fill="none"
              className="chart-green"
              strokeWidth="2"
            />
            {data.map((p, i) => (
              <g key={p.date}>
                <circle
                  cx={x(i)}
                  cy={y(p.caughtCents)}
                  r="4"
                  className="fill-coral"
                />
                <circle
                  cx={x(i)}
                  cy={y(p.recoveredCents)}
                  r="4"
                  className="fill-green"
                />
                <rect
                  x={x(i) - Math.max(8, width / data.length / 2)}
                  y="0"
                  width={Math.max(16, width / data.length)}
                  height={height}
                  fill="transparent"
                  tabIndex={0}
                  role="button"
                  aria-label={`${p.date}: flagged ${money(p.caughtCents, currency)}, recovered ${money(p.recoveredCents, currency)}`}
                  onFocus={() => setHover(i)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setHover(i);
                    }
                  }}
                  onMouseEnter={() => setHover(i)}
                  onClick={() => setHover(i)}
                />
              </g>
            ))}
          </svg>
          <div className="chart-caption numeric">
            {hover !== null && data[hover]
              ? `${data[hover].date} · Flagged ${money(data[hover].caughtCents, currency)} · Recovered ${money(data[hover].recoveredCents, currency)}`
              : `${data[0].date} — ${data[data.length - 1].date} · Select a point for details`}
          </div>
        </>
      ) : (
        <div className="chart-empty">
          No activity in this period. Your trend will appear as audits complete.
        </div>
      )}
      <p className="fine muted">
        Flagged activity counts first-observed rule signals and may overlap. It
        is separate from the conservative exposure estimate above.
      </p>
    </section>
  );
}
