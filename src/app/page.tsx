import type { ReactElement } from "react";

import { ConnectionPanel } from "@/components/connection-panel";

export default function Home(): ReactElement {
  return (
    <main>
      <ConnectionPanel />
    </main>
  );
}
