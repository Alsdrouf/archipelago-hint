"use client";

import { Menu, UnstyledButton } from "@mantine/core";
import type { ReactElement } from "react";

import classes from "@/components/room-nav.module.css";
import type { RoomTab } from "@/lib/room-paths";

/** What a phone shows of the room: one of its tabs, or what is above them elsewhere. */
export type RoomPart = RoomTab | "players" | "feed";

type Entry = { part: RoomPart; label: string; icon: string };

const ENTRIES: readonly Entry[] = [
  {
    part: "players",
    label: "Players",
    icon: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8",
  },
  {
    part: "feed",
    label: "Feed",
    icon: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5",
  },
  {
    part: "hints",
    label: "Hints",
    icon: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.5.4.5 1 .5 1.6h6c0-.6 0-1.2.5-1.600A6 6 0 0 0 12 3",
  },
  {
    part: "checks",
    label: "Checks",
    icon: "M4 6l1.5 1.500L8 5M4 12.500l1.5 1.500L8 11.500M4 19l1.5 1.500L8 18M12 6.500h8M12 13h8M12 19.500h8",
  },
];

const MORE: readonly Entry[] = [
  {
    part: "items",
    label: "Items",
    icon: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8",
  },
  {
    part: "history",
    label: "History",
    icon: "M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18",
  },
  {
    part: "tracker",
    label: "Tracker",
    icon: "M9 4 3 6.500v13.500l6-2.5 6 2.5 6-2.500V4l-6 2.500zM9 4v13.500M15 6.500V20",
  },
];
const MORE_ICON = "M5 12h.01M12 12h.01M19 12h.01";

function Icon({ path }: { path: string }): ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      width={22}
      height={22}
      fill="none"
      stroke="currentColor"
      strokeWidth={path === MORE_ICON ? 3 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={path} />
    </svg>
  );
}

type RoomNavProps = {
  current: RoomPart;
  /** Only the rooms of this website keep it. */
  hasHistory: boolean;
  onOpen: (part: RoomPart) => void;
};

/** The bar at the bottom of a phone, which has no space for the whole room at once. */
export function RoomNav({
  current,
  hasHistory,
  onOpen,
}: RoomNavProps): ReactElement {
  const more: readonly Entry[] = MORE.filter(
    ({ part }: Entry): boolean => part !== "history" || hasHistory,
  );
  const chosen: Entry | undefined = more.find(
    ({ part }: Entry): boolean => part === current,
  );
  return (
    <>
      <div className={classes["space"]} />
      <nav className={classes["nav"]} aria-label="Room">
        {ENTRIES.map(({ part, label, icon }: Entry): ReactElement => (
          <UnstyledButton
            key={part}
            className={classes["button"] ?? ""}
            {...(part === current && {
              "data-active": true,
              "aria-current": "page",
            })}
            onClick={(): void => onOpen(part)}
          >
            <Icon path={icon} />
            {label}
          </UnstyledButton>
        ))}
        <Menu position="top-end" width={200} offset={14}>
          <Menu.Target>
            <UnstyledButton
              className={classes["button"] ?? ""}
              {...(chosen && { "data-active": true, "aria-current": "page" })}
            >
              <Icon path={chosen?.icon ?? MORE_ICON} />
              {chosen?.label ?? "More"}
            </UnstyledButton>
          </Menu.Target>
          <Menu.Dropdown>
            {more.map(({ part, label, icon }: Entry): ReactElement => (
              <Menu.Item
                key={part}
                py="sm"
                leftSection={<Icon path={icon} />}
                onClick={(): void => onOpen(part)}
              >
                {label}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      </nav>
    </>
  );
}
