"use client";

import type { Client, Item, PackageMetadata, Player } from "archipelago.js";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { getHintStore, type HintSnapshot, type HintStore, type RoomHint } from "@/lib/hint-store";

import { openPack, type Pack } from "@/lib/poptracker/pack";
import {
  forgetPack,
  loadSavedPack,
  savePack,
  type SavedPack,
} from "@/lib/poptracker/pack-storage";
import type {
  ApHint,
  ApItem,
  ApPlayer,
  ClickButton,
  FromWorker,
  JsonObject,
  JsonValue,
  PackLayout,
  ToWorker,
  TrackerState,
} from "@/lib/poptracker/types";

/** How long a pack may take to start before it's stopped. */
const START_LIMIT_MS: number = 20_000;
const LOG_LIMIT: number = 500;

export type LogLine = { line: string; isError: boolean };

export type TrackerStatus = "searching" | "empty" | "starting" | "ready" | "failed";

type Opened = { pack: Pack; fileName: string; bytes: Uint8Array; variant: string };

export type TrackerSession = {
  status: TrackerStatus;
  /** Why the pack stopped. */
  error: string;
  /** Why a chosen file couldn't be opened. */
  pickError: string;
  pack: Pack | null;
  fileName: string;
  variant: string;
  layout: PackLayout | null;
  state: TrackerState | null;
  logs: LogLine[];
  choose: (file: File) => void;
  setVariant: (variant: string) => void;
  remove: () => void;
  click: (item: number, button: ClickButton) => void;
};

function toApItem(item: Item, index: number): ApItem {
  return { index, id: item.id, name: item.name, player: item.sender.slot };
}

/** Runs a PopTracker pack for the connected player, fed by the room. */
export function useTracker(client: Client): TrackerSession {
  const game: string = client.players.self.game;
  const [searched, setSearched] = useState<boolean>(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [error, setError] = useState<string>("");
  const [pickError, setPickError] = useState<string>("");
  const [layout, setLayout] = useState<PackLayout | null>(null);
  const [state, setState] = useState<TrackerState | null>(null);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [worker, setWorker] = useState<Worker | null>(null);

  const show = useCallback((next: Opened | null): void => {
    setOpened(next);
    setLayout(null);
    setState(null);
    setLogs([]);
    setError("");
    setPickError("");
  }, []);

  // Opens the pack saved for this game, if there is one.
  useEffect((): (() => void) => {
    let cancelled: boolean = false;
    loadSavedPack(game)
      .then((saved: SavedPack | null): void => {
        if (cancelled || !saved) return;
        setOpened({ pack: openPack(saved.bytes), ...saved });
      })
      .catch((): void => undefined)
      .finally((): void => {
        if (!cancelled) setSearched(true);
      });
    return (): void => {
      cancelled = true;
    };
  }, [game]);

  const pack: Pack | null = opened?.pack ?? null;
  useEffect((): (() => void) => (): void => pack?.close(), [pack]);

  const variant: string = opened?.variant ?? "";
  useEffect((): (() => void) | undefined => {
    if (!pack) return undefined;
    let disposed: boolean = false;
    const running: Worker = new Worker(new URL("./tracker.worker.ts", import.meta.url), {
      type: "module",
      name: "PopTracker pack",
    });
    const post = (message: ToWorker): void => {
      if (!disposed) running.postMessage(message);
    };
    const fail = (message: string): void => {
      if (disposed) return;
      setError(message);
      running.terminate();
    };
    const log = (line: string, isError: boolean): void => {
      setLogs((lines: LogLine[]): LogLine[] => [
        ...lines.slice(-(LOG_LIMIT - 1)),
        { line, isError },
      ]);
    };
    const timer: ReturnType<typeof setTimeout> = setTimeout((): void => {
      fail("The pack took too long to start, so it was stopped.");
    }, START_LIMIT_MS);

    const onItems = (items: Item[], start: number): void => {
      post({
        type: "items",
        items: items.map((item: Item, offset: number): ApItem => toApItem(item, start + offset)),
      });
    };
    const onLocations = (ids: number[]): void => {
      post({ type: "locations", ids });
    };

    const connect = async (): Promise<void> => {
      const self: Player = client.players.self;
      const slotData: JsonObject = await self.fetchSlotData<JsonObject>();
      if (disposed) return;
      const names: PackageMetadata | null = client.package.findPackage(game);
      post({
        type: "connect",
        slotData,
        player: self.slot,
        team: self.team,
        seed: client.room.seedName,
        players: (client.players.teams[self.team] ?? []).map(
          (player: Player): ApPlayer => ({
            slot: player.slot,
            alias: player.alias,
            game: player.game,
          }),
        ),
        checked: client.room.checkedLocations,
        missing: client.room.missingLocations,
        game,
        itemNames: { ...names?.reverseItemTable },
        locationNames: { ...names?.reverseLocationTable },
      });
      // What happened before the pack started, then what comes next.
      onItems(client.items.received, 0);
      onLocations(client.room.checkedLocations);
      client.items.on("itemsReceived", onItems);
      client.room.on("locationsChecked", onLocations);
    };

    running.onmessage = (event: MessageEvent<FromWorker>): void => {
      if (disposed) return;
      const message: FromWorker = event.data;
      switch (message.type) {
        case "loaded":
          clearTimeout(timer);
          setLayout(message.layout);
          connect().catch((reason: unknown): void => {
            log(`Couldn't read the slot data: ${String(reason)}`, true);
          });
          break;
        case "state":
          setState(message.state);
          break;
        case "log":
          log(message.line, message.isError);
          break;
        case "get":
          client.storage
            .fetch<Record<string, JsonValue>>(message.keys)
            .then((values: Record<string, JsonValue>): void => {
              for (const key of message.keys) {
                post({ type: "retrieved", key, value: values[key] ?? null });
              }
            })
            .catch((): void => undefined);
          break;
        case "notify":
          client.storage
            .notify<Record<string, JsonValue>>(
              message.keys,
              (key: string, value: JsonValue, old?: JsonValue): void => {
                post({ type: "setReply", key, value, old: old ?? null });
              },
            )
            .catch((): void => undefined);
          break;
        case "failed":
          clearTimeout(timer);
          fail(message.message);
          break;
      }
    };
    running.onerror = (event: ErrorEvent): void => {
      clearTimeout(timer);
      fail(event.message || "The pack's worker stopped.");
    };

    post({
      type: "load",
      files: pack.texts,
      variant,
      // Served by this app, not fetched from the library's default CDN.
      wasm: new URL("../../../node_modules/wasmoon/dist/glue.wasm", import.meta.url).href,
    });
    // The worker is ready to take clicks from here.
    queueMicrotask((): void => {
      if (!disposed) setWorker(running);
    });

    return (): void => {
      disposed = true;
      clearTimeout(timer);
      client.items.off("itemsReceived", onItems);
      client.room.off("locationsChecked", onLocations);
      running.terminate();
    };
  }, [client, game, pack, variant]);

  const choose = useCallback(
    (file: File): void => {
      file
        .arrayBuffer()
        .then((buffer: ArrayBuffer): void => {
          const bytes: Uint8Array = new Uint8Array(buffer);
          let next: Pack;
          try {
            next = openPack(bytes);
          } catch (reason: unknown) {
            setPickError(reason instanceof Error ? reason.message : String(reason));
            return;
          }
          const saved: SavedPack = {
            fileName: file.name,
            bytes,
            variant: next.manifest.variants[0]?.id ?? "",
          };
          show({ pack: next, ...saved });
          savePack(game, saved).catch((): void => undefined);
        })
        .catch((): void => {
          setPickError("Couldn't read this file.");
        });
    },
    [game, show],
  );

  const setVariant = useCallback(
    (next: string): void => {
      if (!opened || next === opened.variant) return;
      show({ ...opened, variant: next });
      savePack(game, { fileName: opened.fileName, bytes: opened.bytes, variant: next }).catch(
        (): void => undefined,
      );
    },
    [game, opened, show],
  );

  const remove = useCallback((): void => {
    show(null);
    forgetPack(game).catch((): void => undefined);
  }, [game, show]);

  // Hints on locations in the player's own world, for the map.
  const hintStore: HintStore = getHintStore(client);
  const hintSnapshot: HintSnapshot = useSyncExternalStore(
    hintStore.subscribe,
    hintStore.getSnapshot,
    hintStore.getSnapshot,
  );
  const ownSlot: number = client.players.self.slot;
  const hints: ApHint[] = useMemo(
    (): ApHint[] =>
      hintSnapshot.hints
        .filter((hint: RoomHint): boolean => hint.finder.slot === ownSlot && !hint.found)
        .map(
          (hint: RoomHint): ApHint => ({
            location: Number(hint.id.slice(hint.id.indexOf(":") + 1)),
            item: hint.item,
            kind: hint.kind,
            receiver: hint.receiver.name,
            priority: hint.wantedBy.length > 0,
          }),
        ),
    [hintSnapshot.hints, ownSlot],
  );
  useEffect((): void => {
    worker?.postMessage({ type: "hints", hints } satisfies ToWorker);
  }, [worker, hints]);

  const click = useCallback(
    (item: number, button: ClickButton): void => {
      worker?.postMessage({ type: "click", item, button } satisfies ToWorker);
    },
    [worker],
  );

  let status: TrackerStatus;
  if (error !== "") status = "failed";
  else if (!searched && !opened) status = "searching";
  else if (!opened) status = "empty";
  else status = layout ? "ready" : "starting";

  return {
    status,
    error,
    pickError,
    pack,
    fileName: opened?.fileName ?? "",
    variant,
    layout,
    state,
    logs,
    choose,
    setVariant,
    remove,
    click,
  };
}
