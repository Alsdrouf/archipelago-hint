import type { RoomAddress } from "@api/contract";
import { useRouter } from "next/navigation";

import { DEFAULT_TAB } from "@/lib/room-paths";
import { openRoom } from "@/lib/saved-connection";
import { closeSession } from "@/lib/session-store";
import { useSite } from "@/lib/site-store";

/** Opens the hints of this website's room as one of its players. */
export function useOpenHints(): (name: string, roomPassword: string) => void {
  const router = useRouter();
  const address: RoomAddress | null = useSite().room;
  return (name: string, roomPassword: string): void => {
    if (address === null) return;
    // One connection at a time, and this can be another player.
    closeSession();
    openRoom({
      host: address.domain,
      port: String(address.port),
      slot: name,
      password: roomPassword,
    });
    router.push(`/${DEFAULT_TAB}`);
  };
}
