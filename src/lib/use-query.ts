import { useMemo, useState } from "react";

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

export function useQuery(initial: string, context: QueryContext): Query {
  const [text, setText] = useState<string>(initial);
  const [appliedText, setAppliedText] = useState<string>(initial);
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
