/** For a LIKE search. These characters would otherwise match anything. */
export const containing = (text: string): string =>
  `%${text.replace(/[\\%_]/g, "\\$&")}%`;
