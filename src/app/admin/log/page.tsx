import type { Metadata } from "next";
import type { ReactElement } from "react";

import { AuditPanel } from "@/components/admin/audit-panel";

export const metadata: Metadata = { title: "Admin log · Archipelago Hint" };

export default function AuditPage(): ReactElement {
  return <AuditPanel />;
}
