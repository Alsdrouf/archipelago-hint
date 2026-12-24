/** What all moving backgrounds need: the size of the page, its colors and the mouse. */

/** Sharper than this can't be seen on something this fine. */
const SHARPNESS_MAX = 2;
/** After a pause, such as in another tab, the rest is skipped. */
export const FRAME_SECONDS_MAX = 1 / 20;

export type Place = { x: number; y: number };

type PageEvents = {
  /** The most pixels of the canvas for one of the page. More take longer to draw. */
  sharpnessMax?: number;
  /** Also once at the start. `ratio` is how many pixels of the canvas one is. */
  onResize: (width: number, height: number, ratio: number) => void;
  /** After another color was chosen, or dark mode. */
  onRecolor: () => void;
  onMove: (mouse: Place) => void;
  onLeave: () => void;
  /** Anywhere, with the mouse or a finger. */
  onPress?: (place: Place) => void;
};

/** Returns how to stop. */
export function watchPage(
  canvas: HTMLCanvasElement,
  {
    sharpnessMax = SHARPNESS_MAX,
    onResize,
    onRecolor,
    onMove,
    onLeave,
    onPress,
  }: PageEvents,
): () => void {
  function handleResize(): void {
    const { clientWidth, clientHeight } = canvas;
    const ratio = Math.min(window.devicePixelRatio, sharpnessMax);
    canvas.width = Math.round(clientWidth * ratio);
    canvas.height = Math.round(clientHeight * ratio);
    onResize(clientWidth, clientHeight, ratio);
  }

  function handleMove({ pointerType, clientX, clientY }: PointerEvent): void {
    // A finger is only there while it scrolls or taps.
    if (pointerType === "mouse") onMove({ x: clientX, y: clientY });
  }

  function handlePress({ clientX, clientY }: PointerEvent): void {
    onPress?.({ x: clientX, y: clientY });
  }

  const root: HTMLElement = document.documentElement;
  const sizes: ResizeObserver = new ResizeObserver(handleResize);
  sizes.observe(canvas);
  const colors: MutationObserver = new MutationObserver(onRecolor);
  colors.observe(root, {
    attributeFilter: [
      "data-mantine-color-scheme",
      "data-accent",
      "data-background-color",
    ],
  });
  window.addEventListener("pointermove", handleMove, { passive: true });
  window.addEventListener("pointerdown", handlePress, { passive: true });
  root.addEventListener("pointerleave", onLeave);
  handleResize();
  return (): void => {
    sizes.disconnect();
    colors.disconnect();
    window.removeEventListener("pointermove", handleMove);
    window.removeEventListener("pointerdown", handlePress);
    root.removeEventListener("pointerleave", onLeave);
  };
}

/** A background that never rests, and is drawn anew each time. */
export type Scene = {
  /** Also once at the start. Phones do this while scrolling, so it has to go on as it was. */
  resize: (width: number, height: number) => void;
  /** The mouse is null while it isn't on the page, or doesn't count. */
  step: (seconds: number, mouse: Place | null) => void;
  /** The pen already has the color. */
  draw: (pen: CanvasRenderingContext2D) => void;
  press?: (place: Place) => void;
};

/**
 * The scene only learns about the mouse while the canvas has data-interactive, which can
 * change at any time. Returns how to stop.
 */
export function playScene(canvas: HTMLCanvasElement, scene: Scene): () => void {
  const pen: CanvasRenderingContext2D | null = canvas.getContext("2d");
  if (!pen) return (): void => undefined;
  let ratio = 1;
  let color = "";
  let mouse: Place | null = null;
  let lastTime: number = performance.now();

  function draw(context: CanvasRenderingContext2D): void {
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = color;
    context.strokeStyle = color;
    scene.draw(context);
    context.globalAlpha = 1;
  }

  const isInteractive = (): boolean => "interactive" in canvas.dataset;

  function readColor(): void {
    color = getComputedStyle(canvas).color;
  }

  function moveOn(time: number): void {
    const seconds = Math.min((time - lastTime) / 1000, FRAME_SECONDS_MAX);
    lastTime = time;
    scene.step(Math.max(seconds, 0), isInteractive() ? mouse : null);
    if (pen) draw(pen);
    frame = requestAnimationFrame(moveOn);
  }

  readColor();
  const stopWatching: () => void = watchPage(canvas, {
    onResize: (width: number, height: number, newRatio: number): void => {
      ratio = newRatio;
      scene.resize(width, height);
      // Another size empties the canvas.
      draw(pen);
    },
    onRecolor: readColor,
    onMove: (place: Place): void => {
      mouse = place;
    },
    onLeave: (): void => {
      mouse = null;
    },
    onPress: (place: Place): void => {
      if (isInteractive()) scene.press?.(place);
    },
  });
  let frame: number = requestAnimationFrame(moveOn);
  return (): void => {
    cancelAnimationFrame(frame);
    stopWatching();
  };
}

export const between = (low: number, high: number): number =>
  low + Math.random() * (high - low);

/** Makes a list as long as it should be for a page of this size, and keeps what it has. */
export function fitCount<T>(list: T[], count: number, create: () => T): void {
  list.length = Math.min(list.length, count);
  while (list.length < count) list.push(create());
}
