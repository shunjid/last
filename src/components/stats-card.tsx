"use client";

import { type CSSProperties, useEffect, useState } from "react";

import { getStats } from "@/client/api";
import { cost, tokens } from "@/lib/format";
import type { UsageStats } from "@/lib/types";

import styles from "./stats-card.module.css";

const REFRESH_MS = 60_000;
const PERIODS = [
  { key: "today", label: "Today", title: "Today" },
  { key: "week", label: "7 days", title: "Last 7 days" },
  { key: "month", label: "30 days", title: "Last 30 days" },
] as const;

export function StatsCard({ active }: { active: boolean }) {
  const [stats, setStats] = useState<UsageStats | null>(null);
  const [failed, setFailed] = useState(false);
  const [period, setPeriod] = useState<keyof UsageStats>("today");

  useEffect(() => {
    if (!active) return;
    let stale = false;
    const load = () => {
      if (document.hidden) return;
      getStats().then(
        (next) => {
          if (stale) return;
          setStats(next);
          setFailed(false);
        },
        () => {
          if (!stale) setFailed(true);
        },
      );
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      stale = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [active]);

  const shown = stats?.[period];
  const tiles = [
    { label: "turns", value: shown ? `${shown.turns}` : "–" },
    { label: "spent", value: shown ? cost(shown.costUsd || null) || "$0.00" : "–" },
    { label: "tokens", value: shown ? tokens(shown.tokens) : "–" },
    { label: "sessions touched", value: shown ? `${shown.sessions}` : "–" },
  ];

  return (
    <aside aria-label="Usage" className={styles.card}>
      <div className={styles.top}>
        <h2 className={styles.title}>{PERIODS.find((item) => item.key === period)?.title}</h2>
        <div className={styles.periods}>
          {PERIODS.map((item) => (
            <button
              aria-pressed={period === item.key}
              className={styles.period}
              key={item.key}
              onClick={() => setPeriod(item.key)}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <dl className={styles.grid}>
        {tiles.map((tile) => (
          <div className={styles.tile} key={tile.label}>
            <dt className={styles.label}>{tile.label}</dt>
            <dd className={styles.value} style={{ "--chars": tile.value.length } as CSSProperties}>
              {tile.value}
            </dd>
          </div>
        ))}
      </dl>
      {failed && <p className={styles.note}>Could not refresh usage.</p>}
    </aside>
  );
}
