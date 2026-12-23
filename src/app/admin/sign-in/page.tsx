import type { Metadata } from "next";
import type { ReactElement } from "react";

import { SecurityPanel } from "@/components/security/security-panel";

export const metadata: Metadata = { title: "Admin sign-in · Archipelago Hint" };

export default function SignInSettingsPage(): ReactElement {
  return <SecurityPanel />;
}
