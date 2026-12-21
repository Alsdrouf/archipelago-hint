import type { ReactElement } from "react";

import { QuerySearch, type QueryExample } from "@/components/query-search";
import type { QueryContext } from "@/lib/hint-query";
import type { Query } from "@/lib/use-query";

/** What the connected player can do now. The search starts with it. */
export const CAN_DO: string = "status: open and inTheWorldOf: me";
const WAITING: string = "status: blocked and itemFor: me";

const EXAMPLES: readonly QueryExample[] = [
  { label: "What I can do", query: CAN_DO },
  // Servers don't keep who asked, but players can only ask for their own items.
  { label: "What I asked for", query: "itemFor: me" },
  { label: "My blocked items", query: WAITING },
  { label: "Both", query: `(${CAN_DO}) or (${WAITING})` },
  { label: "Priorities", query: "priority: any" },
];

type HintSearchProps = { query: Query; context: QueryContext };

export function HintSearch(props: HintSearchProps): ReactElement {
  return (
    <QuerySearch
      {...props}
      kind="hints"
      placeholder="Type a name, or a filter such as status: open"
      examples={EXAMPLES}
      note="Found hints are hidden unless you add status: found or status: any."
    />
  );
}
