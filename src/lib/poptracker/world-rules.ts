import type { PyodideInterface } from "pyodide";

import type { ApItem, JsonObject, Reach, WorldMap } from "@/lib/poptracker/types";

type RulesEvents = {
  reach: (reach: Reach) => void;
  /** The rules can't run. The reason is for the player. */
  failed: (reason: string) => void;
  log: (line: string, isError: boolean) => void;
};

type Connection = {
  game: string;
  slotName: string;
  player: number;
  slotData: JsonObject;
};

/** Calls logic.py's "attempt". */
type Attempt = (name: string, ...args: string[]) => string;

/** Items often come in bursts, and each look at the rules takes a moment. */
const WAIT_MS: number = 150;

class RulesError extends Error {}

async function fetchBytes(url: string): Promise<Uint8Array> {
  const response: Response = await fetch(url);
  if (!response.ok) throw new Error(`Couldn't load ${url}.`);
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * Runs a world's own Python rules with Pyodide, in this worker. Python starts
 * once the player is connected, since the rules depend on the slot data.
 */
export class WorldRules {
  private readonly items: ApItem[] = [];
  private player: number = 0;
  private attempt: Attempt | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly world: WorldMap,
    private readonly python: string,
    private readonly events: RulesEvents,
  ) {}

  connect(connection: Connection): void {
    this.player = connection.player;
    this.start(connection).catch((error: unknown): void => {
      this.fail(error);
    });
  }

  receive(items: ApItem[]): void {
    for (const item of items) this.items[item.index] = item;
    this.updateSoon();
  }

  private async start({ game, slotName, slotData }: Connection): Promise<void> {
    if (this.world.module === "") {
      throw new RulesError("The file isn't packed like an .apworld, so its rules can't run.");
    }
    const { loadPyodide } = (await import(
      /* turbopackIgnore: true */ `${this.python}pyodide/pyodide.mjs`
    )) as typeof import("pyodide");
    const print =
      (isError: boolean): ((line: string) => void) =>
      (line: string): void => {
        this.events.log(line, isError);
      };
    const [python, core, logic]: [PyodideInterface, Uint8Array, Uint8Array] = await Promise.all([
      loadPyodide({
        indexURL: `${this.python}pyodide/`,
        stdout: print(false),
        // Python's warnings go here too, so they aren't counted as errors.
        stderr: print(false),
      }),
      fetchBytes(`${this.python}archipelago.zip`),
      fetchBytes(`${this.python}logic.py`),
    ]);
    python.FS.mkdir("/ap");
    python.FS.mkdir("/ap/custom_worlds");
    python.unpackArchive(core, "zip", { extractDir: "/ap" });
    python.FS.writeFile(`/ap/custom_worlds/${this.world.module}.apworld`, this.world.archive);
    python.FS.writeFile("/ap/logic.py", logic);
    python.runPython(
      'import os, sys\nos.chdir("/ap")\nsys.path.insert(0, "/ap")\nsys.argv = ["tracker"]\nimport logic',
    );
    const attempt = python.runPython("logic.attempt") as Attempt;
    this.attempt = attempt;
    this.call("load", game);
    this.call("connect", game, slotName, JSON.stringify(slotData));
    this.update();
  }

  private call(name: string, ...args: string[]): string {
    if (!this.attempt) return "";
    const [result, error, details] = JSON.parse(this.attempt(name, ...args)) as [
      string,
      string,
      string,
    ];
    if (details !== "") this.events.log(details, true);
    if (error !== "") throw new RulesError(error);
    return result;
  }

  private updateSoon(): void {
    if (!this.attempt || this.timer !== null) return;
    this.timer = setTimeout((): void => {
      this.timer = null;
      try {
        this.update();
      } catch (error: unknown) {
        this.fail(error);
      }
    }, WAIT_MS);
  }

  private update(): void {
    const items: [id: number, flags: number, location: number][] = this.items.map(
      ({ id, flags, location, player }: ApItem): [number, number, number] => [
        id,
        flags,
        // Other players' locations aren't in the player's own world.
        player === this.player ? location : 0,
      ],
    );
    this.events.reach(JSON.parse(this.call("reachable", JSON.stringify(items))) as Reach);
  }

  private fail(error: unknown): void {
    this.attempt = null;
    if (error instanceof RulesError) {
      this.events.failed(error.message);
      return;
    }
    this.events.log(String(error), true);
    this.events.failed("Python couldn't start.");
  }
}
