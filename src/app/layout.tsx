import InitColorSchemeScript from "@mui/material/InitColorSchemeScript";
import type { Metadata, Viewport } from "next";
import { Google_Sans, Google_Sans_Code } from "next/font/google";
import { headers } from "next/headers";

import { EMPTY_STATE, MODE_KEY, SCHEME_KEY } from "@/lib/shared-state";
import { readDrafts, readSharedState } from "@/server/state";

import { Providers } from "./providers";
import "./globals.css";

const sans = Google_Sans({
  display: "swap",
  adjustFontFallback: false,
  fallback: ["system-ui", "-apple-system", "Segoe UI", "sans-serif"],
  subsets: ["latin"],
  variable: "--font-sans",
});
const mono = Google_Sans_Code({
  display: "swap",
  adjustFontFallback: false,
  fallback: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
  subsets: ["latin"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  appleWebApp: { capable: true, statusBarStyle: "default", title: "LAST" },
  description: "LAST — browse and continue your local Claude Code terminal sessions.",
  manifest: "/manifest.webmanifest",
  title: "LAST",
};

export const viewport: Viewport = {
  initialScale: 1,
  interactiveWidget: "resizes-content",
  themeColor: [
    { color: "#f6fbf9", media: "(prefers-color-scheme: light)" },
    { color: "#121714", media: "(prefers-color-scheme: dark)" },
  ],
  viewportFit: "cover",
  width: "device-width",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const [initialState, initialDrafts] = await Promise.all([
    readSharedState().catch((error: unknown) => {
      console.error("[last:state]", error);
      return EMPTY_STATE;
    }),
    readDrafts().catch(() => ({})),
  ]);

  return (
    <html className={`${sans.variable} ${mono.variable}`} lang="en" suppressHydrationWarning>
      <body>
        <InitColorSchemeScript
          attribute="data-theme"
          colorSchemeStorageKey={SCHEME_KEY}
          defaultMode={initialState.prefs.theme}
          modeStorageKey={MODE_KEY}
          nonce={nonce}
        />
        <div id="app-root">
          <Providers initialDrafts={initialDrafts} initialState={initialState} nonce={nonce}>
            {children}
          </Providers>
        </div>
      </body>
    </html>
  );
}
