"use client";

import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider, type StorageManager } from "@mui/material/styles";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v16-appRouter";
import type { ReactNode } from "react";

import { BackGuard } from "@/components/back-guard";
import {
  currentShared,
  dispatch,
  SharedStateProvider,
  subscribeShared,
} from "@/client/shared-state";
import { MODE_KEY, SCHEME_KEY } from "@/lib/shared-state";
import type { DraftEntry, SharedState, ThemeMode } from "@/lib/types";
import { theme } from "@/theme";

function isMode(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark" || value === "system";
}

const serverStorage: StorageManager = ({ key }) => {
  if (key !== MODE_KEY) {
    return {
      get: (fallback: unknown) => fallback,
      set: () => undefined,
      subscribe: () => () => undefined,
    };
  }
  return {
    get: () => currentShared().prefs.theme,
    set: (value: unknown) => {
      if (isMode(value) && value !== currentShared().prefs.theme) {
        void dispatch({ op: "prefs", prefs: { theme: value } });
      }
    },
    subscribe: (handler: (value: unknown) => void) => {
      let last = currentShared().prefs.theme;
      return subscribeShared(() => {
        const next = currentShared().prefs.theme;
        if (next === last) return;
        last = next;
        handler(next);
      });
    },
  };
};

export function Providers({
  children,
  initialDrafts,
  initialState,
  nonce,
}: {
  children: ReactNode;
  initialDrafts: Record<string, DraftEntry>;
  initialState: SharedState;
  nonce?: string;
}) {
  return (
    <SharedStateProvider initialDrafts={initialDrafts} initialState={initialState}>
      <AppRouterCacheProvider options={{ key: "last", nonce }}>
        <ThemeProvider
          theme={theme}
          defaultMode={initialState.prefs.theme}
          modeStorageKey={MODE_KEY}
          colorSchemeStorageKey={SCHEME_KEY}
          storageManager={serverStorage}
          disableTransitionOnChange
        >
          <CssBaseline enableColorScheme />
          {children}
          <BackGuard />
        </ThemeProvider>
      </AppRouterCacheProvider>
    </SharedStateProvider>
  );
}
