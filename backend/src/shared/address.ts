import { isIPv6 } from "node:net";

/** One connection gets at least this much of an IPv6 address for itself. */
const OWN_GROUPS = 4;
const ALL_GROUPS = 8;

/**
 * What to count a visitor by. With IPv6 everyone has countless addresses that start
 * the same, so only the start counts, as otherwise limits would mean nothing.
 */
export function networkOf(address: string): string {
  if (!isIPv6(address) || address.includes("%")) return address;
  // This writes each address in only one way.
  const { hostname } = new URL(`http://[${address}]`);
  const [start = "", end]: string[] = hostname.slice(1, -1).split("::");
  const first: string[] = start === "" ? [] : start.split(":");
  const last: string[] = end ? end.split(":") : [];
  // An IPv4 address, written as an IPv6 one.
  if (first.length === 0 && last.length === 3 && last[0] === "ffff") {
    return address.toLowerCase();
  }
  const groups: string[] = [
    ...first,
    ...new Array<string>(ALL_GROUPS - first.length - last.length).fill("0"),
    ...last,
  ];
  return groups.slice(0, OWN_GROUPS).join(":");
}
