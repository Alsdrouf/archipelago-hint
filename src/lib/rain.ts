/** Rain behind the page. Its drops burst when they are clicked, or reach the ground. */

import {
  between,
  fitCount,
  playScene,
  type Place,
  type Scene,
} from "./page-canvas";

/** One drop for this much of the page, in square pixels. */
const AREA_PER_DROP = 22_000;
const DROPS_MAX = 140;
/** From far away to close, in pixels and pixels per second. */
const RADIUS = [2, 5.5] as const;
const SPEED = [90, 260] as const;
const OPACITY = [0.22, 0.65] as const;
/** The height of the tip over the round part, for a radius of 1. */
const TIP = 3.2;
/** How close to a drop is enough to hit it, as they are small and move. */
const HIT = 26;
/** How drops that burst fly apart, in pixels per second. */
const BURST_SPEED = [50, 170] as const;
const BURST_BITS = 11;
const LANDING_BITS = 3;
const GRAVITY = 420;
const BIT_SECONDS = 0.6;
const RING_SECONDS = 0.45;

/** `depth` is 0 for the farthest and 1 for the closest. */
type Drop = Place & { depth: number };
type Bit = Place & {
  speedX: number;
  speedY: number;
  radius: number;
  age: number;
};
/** Flat ones lie on the ground. */
type Ring = Place & { size: number; isFlat: boolean; age: number };

const mix = ([low, high]: readonly [number, number], part: number): number =>
  low + (high - low) * part;

class Rain implements Scene {
  private width = 0;
  private height = 0;
  private readonly drops: Drop[] = [];
  private bits: Bit[] = [];
  private rings: Ring[] = [];
  /** The one that a click would hit. */
  private aimed: Drop | null = null;

  resize(width: number, height: number): void {
    for (const drop of this.drops) {
      if (drop.x > width) drop.x = Math.random() * width;
    }
    this.width = width;
    this.height = height;
    const count = Math.ceil((width * height) / AREA_PER_DROP);
    fitCount(this.drops, Math.min(count, DROPS_MAX), (): Drop => ({
      x: Math.random() * width,
      y: Math.random() * height,
      depth: Math.random(),
    }));
  }

  step(seconds: number, mouse: Place | null): void {
    for (const drop of this.drops) {
      drop.y += mix(SPEED, drop.depth) * seconds;
      if (drop.y >= this.height) this.land(drop);
    }
    for (const bit of this.bits) {
      bit.age += seconds;
      bit.speedY += GRAVITY * seconds;
      bit.x += bit.speedX * seconds;
      bit.y += bit.speedY * seconds;
    }
    for (const ring of this.rings) ring.age += seconds;
    this.bits = this.bits.filter(({ age }: Bit): boolean => age < BIT_SECONDS);
    this.rings = this.rings.filter(
      ({ age }: Ring): boolean => age < RING_SECONDS,
    );
    this.aimed = mouse && this.findDrop(mouse);
  }

  press(place: Place): void {
    const drop: Drop | null = this.findDrop(place);
    if (!drop) return;
    const { x, y } = drop;
    this.rings.push({
      x,
      y,
      size: 12 + mix(RADIUS, drop.depth) * 4,
      isFlat: false,
      age: 0,
    });
    this.scatter(drop, BURST_BITS, 0, 2 * Math.PI);
    this.startAgain(drop);
  }

  private land(drop: Drop): void {
    drop.y = this.height;
    this.rings.push({
      x: drop.x,
      y: this.height - 2,
      size: mix(RADIUS, drop.depth) * 4,
      isFlat: true,
      age: 0,
    });
    // Only upwards.
    this.scatter(drop, LANDING_BITS, 1.2 * Math.PI, 1.8 * Math.PI);
    this.startAgain(drop);
  }

  private scatter(
    { x, y, depth }: Drop,
    count: number,
    from: number,
    to: number,
  ): void {
    for (let index = 0; index < count; index += 1) {
      const angle = between(from, to);
      const speed = between(...BURST_SPEED);
      this.bits.push({
        x,
        y,
        speedX: Math.cos(angle) * speed,
        speedY: Math.sin(angle) * speed,
        radius: mix(RADIUS, depth) * between(0.2, 0.45),
        age: 0,
      });
    }
  }

  /** Above the page, and not always as high, so that they don't come in rows. */
  private startAgain(drop: Drop): void {
    drop.x = Math.random() * this.width;
    drop.y = -between(20, 20 + this.height / 4);
    drop.depth = Math.random();
  }

  private findDrop({ x, y }: Place): Drop | null {
    let found: Drop | null = null;
    let closest = HIT;
    for (const drop of this.drops) {
      // The middle of the drop with its tip.
      const middle = drop.y - mix(RADIUS, drop.depth);
      const distance = Math.hypot(drop.x - x, middle - y);
      if (distance < closest) {
        closest = distance;
        found = drop;
      }
    }
    return found;
  }

  draw(pen: CanvasRenderingContext2D): void {
    for (const drop of this.drops) {
      const isAimed: boolean = drop === this.aimed;
      const { x, y, depth } = drop;
      const r = mix(RADIUS, depth) * (isAimed ? 1.35 : 1);
      pen.globalAlpha = isAimed ? 1 : mix(OPACITY, depth);
      pen.beginPath();
      pen.moveTo(x, y - TIP * r);
      pen.bezierCurveTo(x + 0.3 * r, y - 1.7 * r, x + r, y - 0.9 * r, x + r, y);
      pen.arc(x, y, r, 0, Math.PI);
      pen.bezierCurveTo(
        x - r,
        y - 0.9 * r,
        x - 0.3 * r,
        y - 1.7 * r,
        x,
        y - TIP * r,
      );
      pen.fill();
    }
    for (const { x, y, radius, age } of this.bits) {
      pen.globalAlpha = 0.8 * (1 - age / BIT_SECONDS);
      pen.beginPath();
      pen.arc(x, y, radius, 0, 2 * Math.PI);
      pen.fill();
    }
    pen.lineWidth = 1.5;
    for (const { x, y, size, isFlat, age } of this.rings) {
      const part = age / RING_SECONDS;
      const r = size * Math.sqrt(part);
      pen.globalAlpha = 0.7 * (1 - part);
      pen.beginPath();
      pen.ellipse(x, y, r, isFlat ? r / 4 : r, 0, 0, 2 * Math.PI);
      pen.stroke();
    }
  }
}

/** Returns how to stop. */
export const startRain = (canvas: HTMLCanvasElement): (() => void) =>
  playScene(canvas, new Rain());
