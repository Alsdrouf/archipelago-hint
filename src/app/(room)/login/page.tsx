import type { Metadata } from "next";
import type { ReactElement } from "react";

import { ConnectForm } from "@/components/connect-form";

export const metadata: Metadata = { title: "Log in · Archipelago Hint" };

export default function LoginPage(): ReactElement {
  return <ConnectForm />;
}
