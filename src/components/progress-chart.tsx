"use client";

import { Group, Paper, Text, UnstyledButton } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { useState, type PointerEvent, type ReactElement } from "react";

import { formatTime } from "@/lib/format";
import { playerColor } from "@/lib/player-colors";
import {
  shareAt,
  type ProgressLine,
  type ProgressPoint,
} from "@/lib/room-results";

const HEIGHT: number = 260;
const MARGIN = { top: 12, right: 16, bottom: 28, left: 44 } as const;
const GRID: readonly number[] = [0, 0.25, 0.5, 0.75, 1];
const DAY: number = 24 * 60 * 60;
const INK: string = "var(--mantine-color-dimmed)";

const CLOCK: Intl.DateTimeFormat = new Intl.DateTimeFormat(undefined, {
  timeStyle: "short",
});
const DATE: Intl.DateTimeFormat = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
});

const toDate = (time: number): Date => new Date(time * 1000);
const percent = (share: number): string =>
  `${String(Math.floor(share * 100))}%`;

type ProgressChartProps = {
  lines: readonly ProgressLine[];
  nameOf: (slot: number) => string;
};

/** How many of their checks everyone had done, over time. */
export function ProgressChart({
  lines,
  nameOf,
}: ProgressChartProps): ReactElement {
  const { ref, width } = useElementSize<HTMLDivElement>();
  const [pointed, setPointed] = useState<number | null>(null);
  /** The player whose line stands out, as lines cross when there are many. */
  const [chosen, setChosen] = useState<number | null>(null);
  const isFaded = ({ slot }: ProgressLine): boolean =>
    chosen !== null && chosen !== slot;
  const [first]: readonly ProgressLine[] = lines;
  const start: number = first?.points[0]?.time ?? 0;
  const end: number = first?.points.at(-1)?.time ?? 1;
  const innerWidth: number = Math.max(0, width - MARGIN.left - MARGIN.right);
  const innerHeight: number = HEIGHT - MARGIN.top - MARGIN.bottom;
  const x = (time: number): number =>
    MARGIN.left + ((time - start) / (end - start)) * innerWidth;
  const y = (share: number): number => MARGIN.top + (1 - share) * innerHeight;

  // A check counts from when it was done, so the lines go in steps.
  const toPath = ({ points }: ProgressLine): string =>
    points
      .map(({ time, share }: ProgressPoint, index: number): string =>
        index === 0
          ? `M${String(x(time))},${String(y(share))}`
          : `H${String(x(time))}V${String(y(share))}`,
      )
      .join("");

  const tickCount: number = Math.max(2, Math.min(6, Math.floor(width / 140)));
  const ticks: number[] = Array.from(
    { length: tickCount },
    (_: unknown, index: number): number =>
      start + ((end - start) * index) / (tickCount - 1),
  );
  const tickFormat: Intl.DateTimeFormat = end - start > 2 * DAY ? DATE : CLOCK;

  const tickLabels: string[] = ticks.map((time: number): string =>
    tickFormat.format(toDate(time)),
  );

  function point(event: PointerEvent<SVGSVGElement>): void {
    const { left } = event.currentTarget.getBoundingClientRect();
    const place: number =
      (event.clientX - left - MARGIN.left) / Math.max(1, innerWidth);
    setPointed(start + Math.min(1, Math.max(0, place)) * (end - start));
  }

  const isRight: boolean = pointed !== null && x(pointed) > width / 2;

  return (
    <>
      <Group gap="md" mb="xs">
        {lines.map((line: ProgressLine): ReactElement => (
          <UnstyledButton
            key={line.slot}
            aria-pressed={chosen === line.slot}
            title="Highlight this player"
            fz="sm"
            opacity={isFaded(line) ? 0.5 : 1}
            onClick={(): void =>
              setChosen(chosen === line.slot ? null : line.slot)
            }
          >
            <Text span inherit c={playerColor(line)} aria-hidden>
              ●{" "}
            </Text>
            {nameOf(line.slot)}
          </UnstyledButton>
        ))}
      </Group>
      <div ref={ref} style={{ position: "relative" }}>
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label="Checks done by each player over time. The table has the current numbers."
            style={{ display: "block", touchAction: "pan-y" }}
            onPointerMove={point}
            onPointerDown={point}
            onPointerLeave={(): void => setPointed(null)}
          >
            {GRID.map((share: number): ReactElement => (
              <g key={share}>
                <line
                  x1={MARGIN.left}
                  x2={width - MARGIN.right}
                  y1={y(share)}
                  y2={y(share)}
                  stroke="var(--mantine-color-default-border)"
                />
                <text
                  x={MARGIN.left - 8}
                  y={y(share)}
                  textAnchor="end"
                  dominantBaseline="middle"
                  fontSize={12}
                  fill={INK}
                >
                  {percent(share)}
                </text>
              </g>
            ))}
            {ticks.map((time: number, index: number): ReactElement => (
              <text
                key={time}
                x={x(time)}
                y={HEIGHT - 8}
                textAnchor={
                  index === 0
                    ? "start"
                    : index === ticks.length - 1
                      ? "end"
                      : "middle"
                }
                fontSize={12}
                fill={INK}
              >
                {/* In a short game, several are in the same minute. */}
                {tickLabels[index] === tickLabels[index - 1]
                  ? null
                  : tickLabels[index]}
              </text>
            ))}
            {lines.map((line: ProgressLine): ReactElement => (
              <path
                key={line.slot}
                d={toPath(line)}
                fill="none"
                strokeWidth={2}
                strokeLinejoin="round"
                opacity={isFaded(line) ? 0.15 : 1}
                style={{ stroke: playerColor(line) }}
              />
            ))}
            {pointed !== null && (
              <>
                <line
                  x1={x(pointed)}
                  x2={x(pointed)}
                  y1={MARGIN.top}
                  y2={HEIGHT - MARGIN.bottom}
                  stroke={INK}
                />
                {lines.map((line: ProgressLine): ReactElement => (
                  <circle
                    key={line.slot}
                    cx={x(pointed)}
                    cy={y(shareAt(line, pointed))}
                    r={4}
                    opacity={isFaded(line) ? 0.15 : 1}
                    strokeWidth={2}
                    stroke="var(--mantine-color-body)"
                    style={{ fill: playerColor(line) }}
                  />
                ))}
              </>
            )}
          </svg>
        )}
        {pointed !== null && (
          <Paper
            withBorder
            shadow="sm"
            p="xs"
            style={{
              position: "absolute",
              top: MARGIN.top,
              pointerEvents: "none",
              ...(isRight
                ? { right: width - x(pointed) + 12 }
                : { left: x(pointed) + 12 }),
            }}
          >
            <Text size="xs" c="dimmed">
              {formatTime(toDate(pointed).toISOString())}
            </Text>
            {[...lines]
              .sort(
                (a: ProgressLine, b: ProgressLine): number =>
                  shareAt(b, pointed) - shareAt(a, pointed),
              )
              .map((line: ProgressLine): ReactElement => (
                <Text key={line.slot} size="xs">
                  <Text span inherit c={playerColor(line)} aria-hidden>
                    ●{" "}
                  </Text>
                  {nameOf(line.slot)}: {percent(shareAt(line, pointed))}
                </Text>
              ))}
          </Paper>
        )}
      </div>
    </>
  );
}
