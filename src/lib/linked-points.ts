/** Points that drift behind the page, with lines to those nearby and to the mouse. */

import {
  between,
  fitCount,
  playScene,
  type Place,
  type Scene,
} from "./page-canvas";

/** One point for this much of the page, in square pixels. */
const AREA_PER_POINT = 13_000;
const POINTS_MAX = 170;
/** In pixels per second. */
const SPEED = [8, 28] as const;
const RADIUS = [1.4, 2.8] as const;
/** How close two points are for a line between them, and a point and the mouse. */
const REACH = 135;
const MOUSE_REACH = 220;
const POINT_OPACITY = 0.6;
/** Of the shortest lines. Longer ones are weaker. */
const LINE_OPACITY = 0.4;
const MOUSE_LINE_OPACITY = 0.85;
/** Points go this far out before they come back on the other side, so lines never jump. */
const MARGIN = REACH;

type Point = Place & { speedX: number; speedY: number; radius: number };

/** Where it goes on after leaving on one side. */
function wrap(value: number, size: number): number {
  const whole = size + 2 * MARGIN;
  return ((((value + MARGIN) % whole) + whole) % whole) - MARGIN;
}

class LinkedPoints implements Scene {
  private width = 0;
  private height = 0;
  private readonly points: Point[] = [];
  private mouse: Place | null = null;

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    const area = (width + 2 * MARGIN) * (height + 2 * MARGIN);
    const count = Math.ceil(area / AREA_PER_POINT);
    fitCount(this.points, Math.min(count, POINTS_MAX), (): Point => {
      const angle = Math.random() * 2 * Math.PI;
      const speed = between(...SPEED);
      return {
        x: between(-MARGIN, width + MARGIN),
        y: between(-MARGIN, height + MARGIN),
        speedX: Math.cos(angle) * speed,
        speedY: Math.sin(angle) * speed,
        radius: between(...RADIUS),
      };
    });
  }

  step(seconds: number, mouse: Place | null): void {
    this.mouse = mouse;
    for (const point of this.points) {
      point.x = wrap(point.x + point.speedX * seconds, this.width);
      point.y = wrap(point.y + point.speedY * seconds, this.height);
    }
  }

  draw(pen: CanvasRenderingContext2D): void {
    const { points, mouse } = this;
    pen.lineWidth = 1;
    points.forEach((point: Point, index: number): void => {
      for (let other = index + 1; other < points.length; other += 1) {
        const end: Point | undefined = points[other];
        if (end) link(pen, point, end, REACH, LINE_OPACITY);
      }
    });
    if (mouse) {
      pen.lineWidth = 1.4;
      for (const point of points) {
        link(pen, mouse, point, MOUSE_REACH, MOUSE_LINE_OPACITY);
      }
    }
    pen.globalAlpha = POINT_OPACITY;
    pen.beginPath();
    for (const { x, y, radius } of points) {
      pen.moveTo(x + radius, y);
      pen.arc(x, y, radius, 0, 2 * Math.PI);
    }
    pen.fill();
  }
}

/** Draws a line when they are close enough. It appears slowly as they come closer. */
function link(
  pen: CanvasRenderingContext2D,
  a: Place,
  b: Place,
  reach: number,
  opacity: number,
): void {
  const distance = Math.hypot(a.x - b.x, a.y - b.y);
  if (distance >= reach) return;
  pen.globalAlpha = opacity * (1 - distance / reach);
  pen.beginPath();
  pen.moveTo(a.x, a.y);
  pen.lineTo(b.x, b.y);
  pen.stroke();
}

/** Returns how to stop. */
export const startLinkedPoints = (canvas: HTMLCanvasElement): (() => void) =>
  playScene(canvas, new LinkedPoints());
