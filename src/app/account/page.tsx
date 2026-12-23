import type { Metadata } from "next";
import { Suspense, type ReactElement } from "react";

import { SecurityPanel } from "@/components/security/security-panel";

export const metadata: Metadata = { title: "Your account · Archipelago Hint" };

export default function OwnAccountPage(): ReactElement {
  return (
    <Suspense>
      <SecurityPanel />
    </Suspense>
  );
}
