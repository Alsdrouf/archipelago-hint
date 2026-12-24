import {
  createTheme,
  type MantineColorsTuple,
  type MantineThemeOverride,
} from "@mantine/core";

/** What people choose in the menu, see look.ts. */
const accent: MantineColorsTuple = [
  "var(--accent-0)",
  "var(--accent-1)",
  "var(--accent-2)",
  "var(--accent-3)",
  "var(--accent-4)",
  "var(--accent-5)",
  "var(--accent-6)",
  "var(--accent-7)",
  "var(--accent-8)",
  "var(--accent-9)",
];

export const theme: MantineThemeOverride = createTheme({
  fontFamily: "var(--font-geist-sans), sans-serif",
  fontFamilyMonospace: "var(--font-geist-mono), monospace",
  defaultRadius: "md",
  colors: { accent },
  primaryColor: "accent",
});
