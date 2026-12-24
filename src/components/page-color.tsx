"use client";

import { useComputedColorScheme } from "@mantine/core";
import type { ReactElement } from "react";

import { PAGE_COLORS } from "@/lib/app-info";

/** Gives the title bar of the installed app the color of the page. */
export function PageColor(): ReactElement {
  const colorScheme: "light" | "dark" = useComputedColorScheme("light");
  return <meta name="theme-color" content={PAGE_COLORS[colorScheme]} />;
}
