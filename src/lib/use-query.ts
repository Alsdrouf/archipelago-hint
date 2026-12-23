import { useMemo, useState } from "react";

import { useAddressState } from "@/lib/address";
import {
  parseQuery,
  type ParsedQuery,
  type QueryContext,
} from "@/lib/hint-query";

export type Query = {
  /** As typed. */
  text: string;
  error: string | null;
  /** The last complete query, so that results stay while typing the next. */
  applied: ParsedQuery;
  appliedText: string;
  setText: (text: string) => void;
};

/** With the last complete query kept by whoever uses it. */
function useQueryText(
  [appliedText, setAppliedText]: readonly [string, (text: string) => void],
  context: QueryContext,
): Query {
  const [text, setText] = useState<string>(appliedText);
  const parsed: ParsedQuery = useMemo(
    (): ParsedQuery => parseQuery(text, context),
    [text, context],
  );
  const applied: ParsedQuery = useMemo(
    (): ParsedQuery => parseQuery(appliedText, context),
    [appliedText, context],
  );
  return {
    text,
    error: parsed.ok ? null : parsed.message,
    applied,
    appliedText,
    setText: (next: string): void => {
      setText(next);
      if (parseQuery(next, context).ok) setAppliedText(next);
    },
  };
}

/** The last complete query is kept in the address, under the given name. */
export function useQuery(
  name: string,
  usual: string,
  context: QueryContext,
): Query {
  return useQueryText(useAddressState<string>(name, usual), context);
}

/** For a search that is only a part of the page, which forgets the query. */
export function useLocalQuery(usual: string, context: QueryContext): Query {
  return useQueryText(useState<string>(usual), context);
}
