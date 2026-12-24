/**
 * The lines of the page's background, which move out of the way of the mouse. Each is
 * a row of points that are pushed away, and pulled back to their place and towards the
 * points next to them. On top of that, all of them sway on the waves that the mouse makes.
 */

import { FRAME_SECONDS_MAX, watchPage, type Place } from "./page-canvas";
import { Water, type Box } from "./water";

/** How far from the mouse the lines notice it, in pixels. */
const REACH = 130;
/** How hard the mouse pushes, and how hard each point is pulled back. */
const PUSH = 10000;
const PULL = 55;
/** How much a point follows the ones next to it. */
const STIFFNESS = 900;
/** How fast it calms down. Lower than about 15 swings a little. */
const DAMPING = 9;
/** How fast the push follows the mouse. */
const FOLLOW = 22;

const STEP_SECONDS = 1 / 120;
/** Closer than this to its place and slower than this, a point is at rest. */
const STILL = 0.05;
/** The distance between two points, in pixels. */
const SPACING = 7;
/** Points are looked at in groups, most of which are far from the mouse. */
const GROUP = 24;

type Point = readonly [x: number, y: number];
type Row = { points: Point[]; isClosed: boolean };
type Style = { width: number; opacity: number };

export type LinePicture = {
  width: number;
  height: number;
  layers: (Style & { rows: Row[] })[];
};

/** Reads "M", "Q" and "Z", which are all that the picture has. */
function readRows(path: string): Row[] {
  const rows: Row[] = [];
  let row: Row = { points: [], isClosed: false };
  for (const [, command, text = ""] of path.matchAll(/([MQZ])([^MQZ]*)/g)) {
    const [a = 0, b = 0, c = 0, d = 0] = (text.match(/-?[\d.]+/g) ?? []).map(
      Number,
    );
    if (command === "M") {
      row = { points: [[a, b]], isClosed: false };
      rows.push(row);
    } else if (command === "Q") {
      const [x, y] = row.points.at(-1) ?? [c, d];
      const length = Math.hypot(a - x, b - y) + Math.hypot(c - a, d - b);
      const count = Math.max(1, Math.round(length / SPACING));
      for (let index = 1; index <= count; index += 1) {
        const t = index / count;
        const s = 1 - t;
        row.points.push([
          s * s * x + 2 * s * t * a + t * t * c,
          s * s * y + 2 * s * t * b + t * t * d,
        ]);
      }
    } else {
      row.isClosed = true;
      // The end is the start again.
      const [first, last] = [row.points[0], row.points.at(-1)];
      if (first && last && isNear(first, last)) row.points.pop();
    }
  }
  return rows.filter(({ points }: Row): boolean => points.length > 1);
}

const isNear = ([ax, ay]: Point, [bx, by]: Point): boolean =>
  Math.hypot(ax - bx, ay - by) < 0.2;

export function readPicture(svg: string): LinePicture {
  const root: Element = new DOMParser().parseFromString(
    svg,
    "image/svg+xml",
  ).documentElement;
  const read = (element: Element, name: string): number =>
    Number(element.getAttribute(name) ?? 1);
  return {
    width: read(root, "width"),
    height: read(root, "height"),
    layers: [...root.querySelectorAll("path")].map((path) => ({
      width: read(path, "stroke-width"),
      opacity: read(path, "opacity"),
      rows: readRows(path.getAttribute("d") ?? ""),
    })),
  };
}

/** Some points of a row that follow each other. */
type Group = {
  first: number;
  /** Not in the group itself. */
  end: number;
  /** The point to draw the last piece to. -1 at the end of a line. */
  next: number;
  layer: number;
  /** Where its points belong. */
  box: Box;
  isMoving: boolean;
  /** Whether a point of it is in another place than usual. */
  isAway: boolean;
  /** Whether waves carry it. */
  isCarried: boolean;
};

const joinBoxes = (a: Box | null, b: Box): Box =>
  a === null
    ? b
    : {
        left: Math.min(a.left, b.left),
        top: Math.min(a.top, b.top),
        right: Math.max(a.right, b.right),
        bottom: Math.max(a.bottom, b.bottom),
      };

const touches = (a: Box, b: Box): boolean =>
  a.left <= b.right &&
  a.right >= b.left &&
  a.top <= b.bottom &&
  a.bottom >= b.top;

/** All points of a page of this size, with the picture next to itself. */
class Lines {
  readonly groups: Group[] = [];
  /** Where each point belongs. */
  private readonly homeX: Float32Array;
  private readonly homeY: Float32Array;
  /** How far away from there it is. */
  private readonly moveX: Float32Array;
  private readonly moveY: Float32Array;
  private readonly speedX: Float32Array;
  private readonly speedY: Float32Array;
  /** How far the waves carry it, on top of that. */
  private readonly swayX: Float32Array;
  private readonly swayY: Float32Array;
  /** What moves it. */
  private readonly forceX: Float32Array;
  private readonly forceY: Float32Array;
  /** The points next to it, or itself where a line ends. */
  private readonly before: Int32Array;
  private readonly after: Int32Array;
  constructor(picture: LinePicture, width: number, height: number) {
    const rows: (Row & { layer: number })[] = [];
    for (let top = 0; top < height; top += picture.height) {
      for (let left = 0; left < width; left += picture.width) {
        picture.layers.forEach((layer, index: number): void => {
          for (const { points, isClosed } of layer.rows) {
            rows.push({
              points: points.map(([x, y]): Point => [x + left, y + top]),
              isClosed,
              layer: index,
            });
          }
        });
      }
    }
    const count: number = rows.reduce(
      (sum: number, { points }): number => sum + points.length,
      0,
    );
    this.homeX = new Float32Array(count);
    this.homeY = new Float32Array(count);
    this.moveX = new Float32Array(count);
    this.moveY = new Float32Array(count);
    this.speedX = new Float32Array(count);
    this.speedY = new Float32Array(count);
    this.swayX = new Float32Array(count);
    this.swayY = new Float32Array(count);
    this.forceX = new Float32Array(count);
    this.forceY = new Float32Array(count);
    this.before = new Int32Array(count);
    this.after = new Int32Array(count);
    let first = 0;
    /** The ends of lines, by where they are. */
    const ends = new Map<string, number>();
    for (const row of rows) {
      this.addRow(row, first);
      const last = first + row.points.length - 1;
      if (!row.isClosed) {
        this.joinEnd(ends, first);
        this.joinEnd(ends, last);
      }
      first = last + 1;
    }
  }

  private addRow(
    { points, isClosed, layer }: Row & { layer: number },
    first: number,
  ): void {
    const last = first + points.length - 1;
    points.forEach(([x, y]: Point, index: number): void => {
      const at = first + index;
      this.homeX[at] = x;
      this.homeY[at] = y;
      this.before[at] = at > first ? at - 1 : isClosed ? last : at;
      this.after[at] = at < last ? at + 1 : isClosed ? first : at;
    });
    for (let start = first; start <= last; start += GROUP) {
      const end = Math.min(start + GROUP, last + 1);
      const next = end <= last ? end : isClosed ? first : -1;
      let box: Box | null = null;
      for (let at = start; at < end; at += 1) {
        box = joinBoxes(box, this.homeBox(at));
      }
      if (next >= 0) box = joinBoxes(box, this.homeBox(next));
      if (box) {
        this.groups.push({
          first: start,
          end,
          next,
          layer,
          box,
          isMoving: false,
          isAway: false,
          isCarried: false,
        });
      }
    }
  }

  /**
   * A line goes on in the picture next to it. Both of its ends there get the same
   * points next to them, so that they stay together.
   */
  private joinEnd(ends: Map<string, number>, at: number): void {
    const { before, after }: Lines = this;
    const key = `${String(Math.round(this.homeX[at] ?? 0))} ${String(Math.round(this.homeY[at] ?? 0))}`;
    const other: number | undefined = ends.get(key);
    if (other === undefined) {
      ends.set(key, at);
      return;
    }
    const inner = (end: number): number =>
      (before[end] === end ? after[end] : before[end]) ?? end;
    const [a, b] = [inner(at), inner(other)];
    before[at] = a;
    after[at] = b;
    before[other] = a;
    after[other] = b;
    ends.delete(key);
  }

  private homeBox(at: number): Box {
    const x = this.homeX[at] ?? 0;
    const y = this.homeY[at] ?? 0;
    return { left: x, top: y, right: x, bottom: y };
  }

  /** Moves the points near the mouse for a moment. Returns whether any moves. */
  step(x: number, y: number, strength: number): boolean {
    const near: Box = {
      left: x - REACH,
      top: y - REACH,
      right: x + REACH,
      bottom: y + REACH,
    };
    const active: Group[] = this.groups.filter(
      (group: Group): boolean =>
        group.isAway || (strength > 0 && touches(group.box, near)),
    );
    // All forces come first. Otherwise two points would pull each other from different
    // places, which adds a bit of speed each time.
    for (const group of active) this.findForces(group, x, y, strength);
    let isMoving = false;
    for (const group of active) {
      this.moveGroup(group, strength);
      isMoving ||= group.isMoving;
    }
    return isMoving;
  }

  private findForces(
    { first, end }: Group,
    x: number,
    y: number,
    strength: number,
  ): void {
    const { homeX, homeY, moveX, moveY, before, after } = this;
    for (let at = first; at < end; at += 1) {
      const mx = moveX[at] ?? 0;
      const my = moveY[at] ?? 0;
      const one = before[at] ?? at;
      const two = after[at] ?? at;
      let forceX =
        STIFFNESS * (((moveX[one] ?? 0) + (moveX[two] ?? 0)) / 2 - mx) -
        PULL * mx;
      let forceY =
        STIFFNESS * (((moveY[one] ?? 0) + (moveY[two] ?? 0)) / 2 - my) -
        PULL * my;
      const dx = (homeX[at] ?? 0) + mx - x;
      const dy = (homeY[at] ?? 0) + my - y;
      const distance = Math.hypot(dx, dy);
      if (distance < REACH && distance > 0.01) {
        const part = 1 - distance / REACH;
        const push = (PUSH * strength * part * part) / distance;
        forceX += push * dx;
        forceY += push * dy;
      }
      this.forceX[at] = forceX;
      this.forceY[at] = forceY;
    }
  }

  private moveGroup(group: Group, strength: number): void {
    const { first, end }: Group = group;
    const { moveX, moveY, speedX, speedY } = this;
    const calm = Math.exp(-DAMPING * STEP_SECONDS);
    let isMoving = false;
    let isAway = false;
    for (let at = first; at < end; at += 1) {
      const forceX = this.forceX[at] ?? 0;
      const forceY = this.forceY[at] ?? 0;
      const vx = ((speedX[at] ?? 0) + forceX * STEP_SECONDS) * calm;
      const vy = ((speedY[at] ?? 0) + forceY * STEP_SECONDS) * calm;
      const nextX = (moveX[at] ?? 0) + vx * STEP_SECONDS;
      const nextY = (moveY[at] ?? 0) + vy * STEP_SECONDS;
      const isStill =
        Math.abs(vx) + Math.abs(vy) < 1 &&
        Math.abs(forceX) + Math.abs(forceY) < 4;
      // Not while it is pushed, as it would be pushed away again and tremble.
      const isHome =
        strength === 0 && isStill && Math.abs(nextX) + Math.abs(nextY) < STILL;
      moveX[at] = isHome ? 0 : nextX;
      moveY[at] = isHome ? 0 : nextY;
      speedX[at] = isHome ? 0 : vx;
      speedY[at] = isHome ? 0 : vy;
      isMoving ||= !isStill;
      isAway ||= !isHome;
    }
    group.isMoving = isMoving;
    group.isAway = isAway;
  }

  /** Lets the waves carry the points that can be seen. */
  float(water: Water, page: Box): void {
    const { homeX, homeY, moveX, moveY, swayX, swayY } = this;
    const { area, sway } = water;
    for (const group of this.groups) {
      const isCarried: boolean =
        area !== null && touches(group.box, page) && touches(group.box, area);
      if (!isCarried && !group.isCarried) continue;
      group.isCarried = isCarried;
      for (let at = group.first; at < group.end; at += 1) {
        if (isCarried) {
          water.findSway(
            (homeX[at] ?? 0) + (moveX[at] ?? 0),
            (homeY[at] ?? 0) + (moveY[at] ?? 0),
          );
        }
        swayX[at] = isCarried ? sway.x : 0;
        swayY[at] = isCarried ? sway.y : 0;
      }
    }
  }

  private shownX(at: number): number {
    return (
      (this.homeX[at] ?? 0) + (this.moveX[at] ?? 0) + (this.swayX[at] ?? 0)
    );
  }

  private shownY(at: number): number {
    return (
      (this.homeY[at] ?? 0) + (this.moveY[at] ?? 0) + (this.swayY[at] ?? 0)
    );
  }

  /** Where the points of a group are now. */
  boxOf({ first, end, next }: Group): Box {
    const box: Box = {
      left: Infinity,
      top: Infinity,
      right: -Infinity,
      bottom: -Infinity,
    };
    const add = (at: number): void => {
      const x = this.shownX(at);
      const y = this.shownY(at);
      box.left = Math.min(box.left, x);
      box.top = Math.min(box.top, y);
      box.right = Math.max(box.right, x);
      box.bottom = Math.max(box.bottom, y);
    };
    for (let at = first; at < end; at += 1) add(at);
    if (next >= 0) add(next);
    return box;
  }

  trace(context: CanvasRenderingContext2D, group: Group): void {
    const { first, end, next } = group;
    context.moveTo(this.shownX(first), this.shownY(first));
    for (let at = first + 1; at < end; at += 1) {
      context.lineTo(this.shownX(at), this.shownY(at));
    }
    if (next >= 0) context.lineTo(this.shownX(next), this.shownY(next));
  }
}

/** Draws the picture all over the canvas, and moves it. Returns how to stop. */
export function startMovingLines(
  canvas: HTMLCanvasElement,
  picture: LinePicture,
): () => void {
  const context: CanvasRenderingContext2D | null = canvas.getContext("2d");
  if (!context) return (): void => undefined;
  const pen: CanvasRenderingContext2D = context;
  let lines: Lines = new Lines(picture, 0, 0);
  let water: Water = new Water(0, 0, STEP_SECONDS);
  let ratio = 1;
  let color = "";
  let frame: number | null = null;
  let lastTime = 0;
  let spare = 0;
  /** What was drawn in another place than usual. */
  let drawn: Box | null = null;
  /** The mouse, and where it pushes, which follows it. */
  const mouse = { x: 0, y: 0, isHere: false };
  const push = { x: 0, y: 0, strength: 0 };

  function draw(area: Box): void {
    // Whole pixels, or the edges of the area would show.
    const left = Math.floor((area.left - 2) * ratio);
    const top = Math.floor((area.top - 2) * ratio);
    const width = Math.ceil((area.right + 2) * ratio) - left;
    const height = Math.ceil((area.bottom + 2) * ratio) - top;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.save();
    pen.beginPath();
    pen.rect(left, top, width, height);
    pen.clip();
    pen.clearRect(left, top, width, height);
    pen.scale(ratio, ratio);
    pen.strokeStyle = color;
    pen.lineJoin = "round";
    const shown: Group[] = lines.groups.filter((group: Group): boolean =>
      touches(joinBoxes(group.box, lines.boxOf(group)), area),
    );
    picture.layers.forEach(({ width: size, opacity }, layer: number): void => {
      pen.lineWidth = size;
      pen.globalAlpha = opacity;
      // All at once, as lines that overlap would be darker there.
      pen.beginPath();
      for (const group of shown) {
        if (group.layer === layer) lines.trace(pen, group);
      }
      pen.stroke();
    });
    pen.restore();
  }

  function drawAll(): void {
    color = getComputedStyle(canvas).color;
    draw({
      left: 0,
      top: 0,
      right: canvas.width / ratio,
      bottom: canvas.height / ratio,
    });
  }

  function resize(width: number, height: number, newRatio: number): void {
    ratio = newRatio;
    lines = new Lines(picture, width, height);
    water = new Water(width, height, STEP_SECONDS);
    drawn = null;
    drawAll();
    wake();
  }

  function moveOn(time: number): void {
    const seconds = Math.min((time - lastTime) / 1000, FRAME_SECONDS_MAX);
    lastTime = time;
    spare += Math.max(seconds, 0);
    const follow = 1 - Math.exp(-FOLLOW * STEP_SECONDS);
    let isMoving = true;
    while (spare >= STEP_SECONDS) {
      spare -= STEP_SECONDS;
      const moveX = (mouse.x - push.x) * follow;
      const moveY = (mouse.y - push.y) * follow;
      push.x += moveX;
      push.y += moveY;
      const wanted = mouse.isHere ? 1 : 0;
      push.strength += (wanted - push.strength) * follow;
      if (Math.abs(wanted - push.strength) < 0.005) push.strength = wanted;
      const isFollowing =
        push.strength !== wanted ||
        Math.hypot(mouse.x - push.x, mouse.y - push.y) > 0.1;
      isMoving = lines.step(push.x, push.y, push.strength) || isFollowing;
      if (mouse.isHere) water.stir(push.x, push.y, moveX, moveY);
      water.step();
    }
    water.settle();
    lines.float(water, {
      left: 0,
      top: 0,
      right: canvas.clientWidth,
      bottom: canvas.clientHeight,
    });
    let area: Box | null = null;
    for (const group of lines.groups) {
      if (group.isAway || group.isCarried) {
        area = joinBoxes(area, lines.boxOf(group));
      }
    }
    const changed: Box | null =
      area && drawn ? joinBoxes(drawn, area) : (area ?? drawn);
    if (changed) draw(changed);
    drawn = area;
    // At rest, nothing runs until the mouse moves again.
    const isBusy: boolean = isMoving || water.area !== null;
    frame = isBusy ? requestAnimationFrame(moveOn) : null;
  }

  function wake(): void {
    if (frame !== null) return;
    lastTime = performance.now();
    spare = 0;
    frame = requestAnimationFrame(moveOn);
  }

  function handleMove({ x, y }: Place): void {
    mouse.x = x;
    mouse.y = y;
    if (!mouse.isHere && push.strength < 0.05) {
      push.x = mouse.x;
      push.y = mouse.y;
    }
    mouse.isHere = true;
    wake();
  }

  function handleLeave(): void {
    mouse.isHere = false;
    wake();
  }

  const stopWatching: () => void = watchPage(canvas, {
    // Browsers draw lines up to one pixel wide about ten times as fast as wider ones.
    sharpnessMax: 1,
    onResize: resize,
    onRecolor: drawAll,
    onMove: handleMove,
    onLeave: handleLeave,
  });
  return (): void => {
    if (frame !== null) cancelAnimationFrame(frame);
    stopWatching();
  };
}
