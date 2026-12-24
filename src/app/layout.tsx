import "@mantine/core/styles.css";
import "./color-scheme-fade.css";
import "./glass.css";
import "./page-background.css";
import "./phone.css";

import { APP_NAME } from "@api/contract";
import {
  ColorSchemeScript,
  mantineHtmlProps,
  MantineProvider,
} from "@mantine/core";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { ReactElement } from "react";

import { PageBackground } from "@/components/page-background";
import { PageColor } from "@/components/page-color";
import { APP_DESCRIPTION } from "@/lib/app-info";
import { LOOK_SCRIPT, LOOK_STYLES } from "@/lib/look";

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
  description: APP_DESCRIPTION,
};

export const viewport: Viewport = {
  // The bar at the bottom keeps clear of rounded corners by itself.
  viewportFit: "cover",
  // Otherwise the keyboard of a phone covers what is at the bottom.
  interactiveWidget: "resizes-content",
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
        <style dangerouslySetInnerHTML={{ __html: LOOK_STYLES }} />
        <script dangerouslySetInnerHTML={{ __html: LOOK_SCRIPT }} />
      </head>
      <body>
        <MantineProvider theme={theme} defaultColorScheme="auto">
          <PageColor />
          <PageBackground />
          {children}
        </MantineProvider>
      </body>
    </html>
  );
}
