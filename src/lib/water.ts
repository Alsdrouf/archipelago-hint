/**
 * A surface of water under the page. The mouse makes waves on it, which spread out in
 * circles and carry the lines along. It is larger than the page and calms down out there,
 * so waves leave the page instead of coming back from its edges.
 */

/** The distance between two places where the height is known, in pixels. */
const CELL = 12;
/** How far the water goes on past the page, in cells. */
const SHORE = 24;
/** How fast waves travel, in pixels per second. */
const WAVE_SPEED = 420;
/** How fast waves get weaker, on the page and at the very end of the shore. */
const CALM = 1.6;
const SHORE_CALM = 30;
/** How wide the waves are that the mouse makes, and how high. */
const WIDTH = 26;
const HEIGHT = 420;
/** The farthest that the mouse counts for at once, in pixels. */
const STROKE_MAX = 14;
/** Waves move the lines less than this, in pixels. */
const SWAY_MAX = 18;
/** Waves that move the lines less than this can't be seen. */
const FLAT = 0.06;

export type Box = { left: number; top: number; right: number; bottom: number };

export class Water {
  /** Where the waves are. Null when the water is still. */
  area: Box | null = null;
  /** How far the last place that was asked for is moved. */
  readonly sway = { x: 0, y: 0 };
  private readonly columns: number;
  private readonly rows: number;
  private readonly height: Float64Array;
  private readonly speed: Float64Array;
  /** What is left of the speed after a step. */
  private readonly rest: Float64Array;
  private readonly slopeX: Float64Array;
  private readonly slopeY: Float64Array;
  private readonly seconds: number;

  constructor(width: number, height: number, seconds: number) {
    this.seconds = seconds;
    this.columns = Math.ceil(width / CELL) + 1 + 2 * SHORE;
    this.rows = Math.ceil(height / CELL) + 1 + 2 * SHORE;
    const count = this.columns * this.rows;
    this.height = new Float64Array(count);
    this.speed = new Float64Array(count);
    this.rest = new Float64Array(count);
    this.slopeX = new Float64Array(count);
    this.slopeY = new Float64Array(count);
    for (let row = 0; row < this.rows; row += 1) {
      for (let column = 0; column < this.columns; column += 1) {
        const toEdge = Math.min(
          column,
          row,
          this.columns - 1 - column,
          this.rows - 1 - row,
        );
        // It gets calmer bit by bit, as waves would also come back from a sudden change.
        const part = Math.max(0, 1 - toEdge / SHORE);
        this.rest[row * this.columns + column] = Math.exp(
          -(CALM + SHORE_CALM * part * part) * seconds,
        );
      }
    }
  }

  /** The mouse moves by this much: the water rises before it and sinks behind it. */
  stir(x: number, y: number, moveX: number, moveY: number): void {
    const length = Math.hypot(moveX, moveY);
    if (length < 0.05) return;
    const strength = (HEIGHT * Math.min(length, STROKE_MAX)) / (length * WIDTH);
    const { columns, rows, speed } = this;
    const reach = Math.ceil((WIDTH * 3) / CELL);
    const middleX = Math.round(x / CELL) + SHORE;
    const middleY = Math.round(y / CELL) + SHORE;
    const top = Math.max(1, middleY - reach);
    const bottom = Math.min(rows - 2, middleY + reach);
    const left = Math.max(1, middleX - reach);
    const right = Math.min(columns - 2, middleX + reach);
    for (let row = top; row <= bottom; row += 1) {
      for (let column = left; column <= right; column += 1) {
        const dx = (column - SHORE) * CELL - x;
        const dy = (row - SHORE) * CELL - y;
        const near = Math.exp(-(dx * dx + dy * dy) / (2 * WIDTH * WIDTH));
        const at = row * columns + column;
        speed[at] =
          (speed[at] ?? 0) + strength * near * (dx * moveX + dy * moveY);
      }
    }
    this.area ??= { left: x, top: y, right: x, bottom: y };
  }

  /** Lets the waves travel for a moment. */
  step(): void {
    if (!this.area) return;
    const { columns, rows, height, speed, rest, seconds } = this;
    const pull = (WAVE_SPEED / CELL) ** 2 * seconds;
    for (let row = 1; row < rows - 1; row += 1) {
      const end = (row + 1) * columns - 1;
      for (let at = row * columns + 1; at < end; at += 1) {
        const around =
          (height[at - 1] ?? 0) +
          (height[at + 1] ?? 0) +
          (height[at - columns] ?? 0) +
          (height[at + columns] ?? 0);
        speed[at] =
          ((speed[at] ?? 0) + pull * (around - 4 * (height[at] ?? 0))) *
          (rest[at] ?? 0);
      }
    }
    for (let at = 0; at < height.length; at += 1) {
      height[at] = (height[at] ?? 0) + (speed[at] ?? 0) * seconds;
    }
  }

  /** Finds out how steep the water is, which is what moves the lines. */
  settle(): void {
    if (!this.area) return;
    const { columns, rows, height, slopeX, slopeY } = this;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (let row = SHORE - 1; row <= rows - SHORE; row += 1) {
      for (let column = SHORE - 1; column <= columns - SHORE; column += 1) {
        const at = row * columns + column;
        const x = ((height[at - 1] ?? 0) - (height[at + 1] ?? 0)) / (2 * CELL);
        const y =
          ((height[at - columns] ?? 0) - (height[at + columns] ?? 0)) /
          (2 * CELL);
        slopeX[at] = x;
        slopeY[at] = y;
        if (Math.abs(x) + Math.abs(y) < FLAT) continue;
        left = Math.min(left, column);
        top = Math.min(top, row);
        right = Math.max(right, column);
        bottom = Math.max(bottom, row);
      }
    }
    if (left > right) {
      // Nothing to see anymore. What is left would only keep it going.
      this.area = null;
      for (const values of [height, this.speed, slopeX, slopeY]) values.fill(0);
      return;
    }
    this.area = {
      left: (left - SHORE - 1) * CELL,
      top: (top - SHORE - 1) * CELL,
      right: (right - SHORE + 1) * CELL,
      bottom: (bottom - SHORE + 1) * CELL,
    };
  }

  /** Puts in "sway" how far the waves move what is at a place. */
  findSway(x: number, y: number): void {
    const { columns, slopeX, slopeY, sway } = this;
    const column = Math.floor(x / CELL);
    const row = Math.floor(y / CELL);
    const at = (row + SHORE) * columns + column + SHORE;
    const right = x / CELL - column;
    const down = y / CELL - row;
    const read = (values: Float64Array): number =>
      ((values[at] ?? 0) * (1 - right) + (values[at + 1] ?? 0) * right) *
        (1 - down) +
      ((values[at + columns] ?? 0) * (1 - right) +
        (values[at + columns + 1] ?? 0) * right) *
        down;
    const swayX = read(slopeX);
    const swayY = read(slopeY);
    const less = 1 / (1 + Math.sqrt(swayX * swayX + swayY * swayY) / SWAY_MAX);
    sway.x = swayX * less;
    sway.y = swayY * less;
  }
}
