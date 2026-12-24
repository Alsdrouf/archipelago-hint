import "@mantine/core/styles.css";
import "./color-scheme-fade.css";
import "./glass.css";
import "./page-background.css";

import { APP_NAME } from "@api/contract";
import {
  ColorSchemeScript,
  mantineHtmlProps,
  MantineProvider,
} from "@mantine/core";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { ReactElement } from "react";

import { PageLines } from "@/components/page-lines";
import { ACCENT_STYLES, LOOK_SCRIPT } from "@/lib/look";

import { theme } from "./theme";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  // Pages only give their own part.
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: "Follow, host and track Archipelago games",
};

export default function RootLayout({
  children,
}: LayoutProps<"/">): ReactElement {
  return (
    <html
      lang="en"
      {...mantineHtmlProps}
      className={`${geistSans.variable} ${geistMono.variable}`}
    >
      <head>
        <ColorSchemeScript defaultColorScheme="auto" />
        <style dangerouslySetInnerHTML={{ __html: ACCENT_STYLES }} />
        <script dangerouslySetInnerHTML={{ __html: LOOK_SCRIPT }} />
      </head>
      <body>
        <MantineProvider theme={theme} defaultColorScheme="auto">
          <PageLines />
          {children}
        </MantineProvider>
      </body>
    </html>
  );
}
