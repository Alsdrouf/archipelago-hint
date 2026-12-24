import type { ReactElement, SVGProps } from "react";

import classes from "@/components/background-preview.module.css";
import type { Background } from "@/lib/look";

/** Small pictures of the backgrounds, that move like them. */

type PictureProps = { isInteractive: boolean };

const WIDTH = 120;
const HEIGHT = 64;

/** Later ones start later, so that not all move at once. */
const delay = (seconds: number): SVGProps<SVGElement>["style"] => ({
  animationDelay: `${String(seconds)}s`,
});

function Mouse({ x, y }: { x: number; y: number }): ReactElement {
  return (
    <path
      className={classes["mouse"]}
      d={`M${String(x)} ${String(y)}v13l3.3-3 2.2 5 2.3-1-2.2-4.900h4.400z`}
    />
  );
}

function Lines({ isInteractive }: PictureProps): ReactElement {
  return isInteractive ? (
    <MovingLines />
  ) : (
    <g className={classes["lines"]}>
      <path d="M-5 14C20 2 38 24 62 13S104 4 125 14" />
      <path d="M-5 30C18 18 36 42 64 28S102 20 125 31" />
      <path d="M-5 47C22 34 40 58 66 45S100 36 125 48" />
      <path d="M-5 63C24 52 42 72 68 60S102 54 125 64" />
      <ellipse cx={92} cy={40} rx={9} ry={5} />
    </g>
  );
}

function MovingLines(): ReactElement {
  return (
    <>
      <g className={classes["lines"]}>
        {[
          "M-5 12C22 8 36 5 60 4S100 9 125 13",
          "M-5 26C24 25 34 12 60 11S96 24 125 26",
          "M-5 38C24 39 34 53 60 54S96 40 125 38",
          "M-5 52C22 55 36 60 60 61S100 55 125 51",
        ].map((path: string, index: number): ReactElement => (
          <path
            key={path}
            className={classes["wave"]}
            style={delay(index * -0.6)}
            d={path}
          />
        ))}
      </g>
      <Mouse x={57} y={25} />
    </>
  );
}

type Drop = { x: number; size: number; seconds: number; start: number };

const DROPS: readonly Drop[] = [
  { x: 10, size: 2.6, seconds: 2.4, start: 0.3 },
  { x: 24, size: 1.6, seconds: 3.6, start: 2.9 },
  { x: 36, size: 3.4, seconds: 1.9, start: 1.2 },
  { x: 50, size: 1.8, seconds: 3.3, start: 0.8 },
  { x: 63, size: 2.8, seconds: 2.3, start: 1.9 },
  { x: 76, size: 1.5, seconds: 3.8, start: 1.7 },
  { x: 88, size: 3.2, seconds: 2, start: 0.5 },
  { x: 101, size: 2, seconds: 3, start: 2.2 },
  { x: 112, size: 2.6, seconds: 2.5, start: 1.4 },
];

function Rain({ isInteractive }: PictureProps): ReactElement {
  return (
    <>
      {DROPS.map(({ x, size, seconds, start }: Drop): ReactElement => (
        <g
          key={x}
          className={classes["drop"]}
          style={{
            animationDuration: `${String(seconds)}s`,
            ...delay(-start),
          }}
        >
          <path
            transform={`translate(${String(x)}) scale(${String(size)})`}
            opacity={size / 4}
            d="M0-3.200C.3-1.7 1-.9 1 0A1 1 0 0 1-1 0C-1-.9-.3-1.7 0-3.2"
          />
        </g>
      ))}
      {isInteractive && (
        <>
          <circle className={classes["pop"]} cx={56} cy={26} r={12} />
          <Mouse x={56} y={26} />
        </>
      )}
    </>
  );
}

type Point = readonly [x: number, y: number];

const MOUSE: Point = [62, 30];
const POINTS: readonly Point[] = [
  [12, 14],
  [30, 46],
  [38, 18],
  [66, 54],
  [78, 12],
  [90, 38],
  [110, 20],
  [106, 56],
  [8, 54],
];
/** Which points have a line between them. */
const LINKS: readonly (readonly [number, number])[] = [
  [0, 2],
  [1, 2],
  [1, 8],
  [4, 6],
  [5, 6],
  [5, 7],
  [1, 3],
  [3, 5],
];
/** Which have one to the mouse. */
const NEAR_MOUSE: readonly number[] = [2, 1, 3, 5, 4];

function Link({
  from: [x1, y1],
  to: [x2, y2],
  ...props
}: { from: Point; to: Point } & Omit<
  SVGProps<SVGLineElement>,
  "from" | "to"
>): ReactElement {
  return <line x1={x1} y1={y1} x2={x2} y2={y2} {...props} />;
}

function LinkedPoints({ isInteractive }: PictureProps): ReactElement {
  const at = (index: number): Point => POINTS[index] ?? MOUSE;
  const near: readonly number[] = isInteractive ? NEAR_MOUSE : [];
  return (
    <>
      <g stroke="currentColor">
        {LINKS.map(([from, to]): ReactElement => (
          <Link
            key={`${String(from)} ${String(to)}`}
            from={at(from)}
            to={at(to)}
            opacity={0.35}
            strokeWidth={0.8}
          />
        ))}
        {near.map((to: number, index: number): ReactElement => (
          <Link
            key={to}
            className={classes["link"]}
            style={delay(index * -0.7)}
            from={MOUSE}
            to={at(to)}
          />
        ))}
      </g>
      {POINTS.map(([x, y]: Point): ReactElement => (
        <circle key={x} cx={x} cy={y} r={2} opacity={0.8} />
      ))}
      {isInteractive && <Mouse x={MOUSE[0]} y={MOUSE[1]} />}
    </>
  );
}

const PICTURES: Readonly<
  Record<Background, (props: PictureProps) => ReactElement>
> = {
  lines: Lines,
  rain: Rain,
  points: LinkedPoints,
};

export function BackgroundPreview({
  background,
  isInteractive,
}: PictureProps & { background: Background }): ReactElement {
  const Picture: (props: PictureProps) => ReactElement = PICTURES[background];
  return (
    <svg
      viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
      className={classes["picture"]}
      fill="currentColor"
      aria-hidden
    >
      <Picture isInteractive={isInteractive} />
    </svg>
  );
}
