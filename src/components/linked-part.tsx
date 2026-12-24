import { UnstyledButton } from "@mantine/core";
import type { ReactElement } from "react";

import { ColoredPart } from "@/components/colored-part";
import classes from "@/components/feed-line.module.css";
import { PlayerFiles } from "@/components/player-files";
import type { FeedPart } from "@/lib/server-feed";

type LinkedPartProps = {
  part: FeedPart;
  /** Null for rooms that this website doesn't host. */
  roomId: string | null;
  /** Undefined for the server, which plays none. */
  gameOf: (slot: number) => string | undefined;
  /** Opens the item or check. Null when nothing more is known about it. */
  onOpen: (() => void) | null;
};

/** A piece of a message. Players, items and checks open their window. */
export function LinkedPart({
  part,
  roomId,
  gameOf,
  onOpen,
}: LinkedPartProps): ReactElement {
  const content: ReactElement = <ColoredPart {...part} />;
  if (part.kind === "text" || part.kind === "entrance") return content;
  if (part.kind === "player") {
    const game: string | undefined = gameOf(part.slot);
    if (roomId === null || game === undefined) return content;
    return (
      <PlayerFiles
        roomId={roomId}
        slot={part.slot}
        name={part.text}
        game={game}
      >
        {content}
      </PlayerFiles>
    );
  }
  if (onOpen === null) return content;
  return (
    <UnstyledButton
      className={classes.link}
      fz="inherit"
      lh="inherit"
      aria-label={`Details of ${part.text}`}
      aria-haspopup="dialog"
      onClick={onOpen}
    >
      {content}
    </UnstyledButton>
  );
}
