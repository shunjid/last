"use client";

import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import type { ReactNode } from "react";

import { IconSidebar } from "./icons";
import styles from "./view-header.module.css";

export function ViewHeader({
  actions,
  attention,
  onToggleSidebar,
  sidebarHidden,
  subtitle,
  swatch,
  title,
}: {
  actions?: ReactNode;
  attention: boolean;
  onToggleSidebar: () => void;
  sidebarHidden: boolean;
  subtitle?: string;
  swatch?: string;
  title: string;
}) {
  return (
    <header className={styles.root}>
      <Tooltip title="Show the sidebar (⌘B)">
        <IconButton
          aria-label={
            attention ? "Show the sidebar. A session needs your answer" : "Show the sidebar"
          }
          className={`${styles.tap} ${sidebarHidden ? "" : styles.drawerOnly}`}
          onClick={onToggleSidebar}
        >
          <IconSidebar />
          {attention && <span aria-hidden className={styles.attention} />}
        </IconButton>
      </Tooltip>
      {swatch && <span aria-hidden className={styles.swatch} style={{ background: swatch }} />}
      <div className={styles.titles}>
        <h1 className={styles.title}>{title}</h1>
        {subtitle && <span className={styles.subtitle}>{subtitle}</span>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
