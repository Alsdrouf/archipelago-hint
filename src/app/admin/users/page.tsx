import type { Metadata } from "next";
import type { ReactElement } from "react";

import { UsersPanel } from "@/components/admin/users-panel";

export const metadata: Metadata = { title: "Users · Archipelago Hint" };

export default function UsersPage(): ReactElement {
  return <UsersPanel />;
}
