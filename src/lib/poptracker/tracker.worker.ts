/**
 * Runs a pack's scripts away from the page: they can't see the connection,
 * the saved password or the page itself.
 */
import { LuaFactory } from "wasmoon";

import { MapTracker } from "@/lib/poptracker/map-tracker";
import { Tracker, type TrackerRuntime } from "@/lib/poptracker/tracker";
import type { FromWorker, Reach, ToWorker } from "@/lib/poptracker/types";
import { WorldRules } from "@/lib/poptracker/world-rules";

type WorkerScope = {
  postMessage: (message: FromWorker) => void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
};

type LoadMessage = Extract<ToWorker, { type: "load" }>;

// The project's types describe a page, not a worker.
const scope = globalThis as unknown as WorkerScope;
let tracker: TrackerRuntime | null = null;
let rules: WorldRules | null = null;
let queue: Promise<void> = Promise.resolve();
let stateTimer: ReturnType<typeof setTimeout> | null = null;

function send(message: FromWorker): void {
  scope.postMessage(message);
}

/** Sends the state once a burst of changes is over. */
function sendStateSoon(): void {
  if (stateTimer !== null || !tracker?.takeDirty()) return;
  stateTimer = setTimeout((): void => {
    stateTimer = null;
    if (tracker) send({ type: "state", state: tracker.state() });
  }, 30);
}

function createPack({ wasm, files, variant }: LoadMessage): Promise<Tracker> {
  return Tracker.create(new LuaFactory(wasm), files, variant, {
    log: (line: string, isError: boolean): void => {
      send({ type: "log", line, isError });
    },
    get: (keys: string[]): void => {
      send({ type: "get", keys });
    },
    notify: (keys: string[]): void => {
      send({ type: "notify", keys });
    },
  });
}

async function handle(message: ToWorker): Promise<void> {
  if (message.type === "load") {
    tracker?.close();
    rules = null;
    const { world, python }: LoadMessage = message;
    if (world) {
      const map: MapTracker = new MapTracker(world);
      rules = new WorldRules(world, python, {
        reach: (reach: Reach): void => {
          map.setReach(reach);
          sendStateSoon();
        },
        failed: (reason: string): void => {
          map.failRules(reason);
          sendStateSoon();
        },
        log: (line: string, isError: boolean): void => {
          send({ type: "log", line, isError });
        },
      });
      tracker = map;
    } else {
      tracker = await createPack(message);
    }
    send({ type: "loaded", layout: tracker.layout() });
    send({ type: "state", state: tracker.state() });
    return;
  }
  if (!tracker) return;
  switch (message.type) {
    case "connect":
      tracker.connect(message);
      rules?.connect(message);
      break;
    case "items":
      tracker.receive(message.items);
      rules?.receive(message.items);
      break;
    case "locations":
      tracker.check(message.ids);
      break;
    case "retrieved":
      tracker.retrieved(message.key, message.value);
      break;
    case "setReply":
      tracker.setReply(message.key, message.value, message.old);
      break;
    case "hints":
      tracker.setHints(message.hints);
      break;
    case "click":
      tracker.click(message.item, message.button);
      break;
  }
  sendStateSoon();
}

scope.onmessage = (event: MessageEvent<ToWorker>): void => {
  const message: ToWorker = event.data;
  // One at a time, in order: loading waits for the Lua engine.
  queue = queue.then(
    (): Promise<void> =>
      handle(message).catch((error: unknown): void => {
        const text: string = error instanceof Error ? error.message : String(error);
        if (message.type === "load") send({ type: "failed", message: text });
        else send({ type: "log", line: text, isError: true });
      }),
  );
};
