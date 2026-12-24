import { APP_NAME } from "@api/contract";
import type { MetadataRoute } from "next";

import { APP_DESCRIPTION, PAGE_COLORS } from "@/lib/app-info";

/** Lets browsers install the website as an app, with its own icon and window. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    // Stays the same, as browsers tell apps apart by it.
    id: "/",
    name: APP_NAME,
    short_name: "Archipelago",
    description: APP_DESCRIPTION,
    // It goes on to the hints for those who are remembered.
    start_url: "/login",
    scope: "/",
    display: "standalone",
    // Only until the page is there, see page-color.tsx.
    background_color: PAGE_COLORS.dark,
    theme_color: PAGE_COLORS.dark,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
