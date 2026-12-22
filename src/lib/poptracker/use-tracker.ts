"use client";

import type { Client, Item, PackageMetadata, Player } from "archipelago.js";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { getHintStore, type HintSnapshot, type HintStore, type RoomHint } from "@/lib/hint-store";

import { openPack, readZipKind, type Pack, type ZipKind } from "@/lib/poptracker/pack";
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

type ChosenFile = { name: string; bytes: Uint8Array };

type Opened = SavedPack & { pack: Pack };

/** Opens the chosen files: a pack, a world with a map, or the pictures of a world's map. */
function openFiles(
  files: ChosenFile[],
  current: Opened | null,
  asPictures: boolean,
): Opened {
  const kinds: ZipKind[] = files.map(({ bytes }: ChosenFile): ZipKind => readZipKind(bytes));
  const main: ChosenFile | undefined = files[kinds.indexOf("world")] ?? files[kinds.indexOf("pack")];
  const other: ChosenFile | undefined = files.find((file: ChosenFile): boolean => file !== main);

  // A PopTracker pack can hold the pictures too.
  const pictures: ChosenFile | undefined = kinds.includes("world") ? other : asPictures ? files[0] : other;
  if (!kinds.includes("world") && current?.pack.world && pictures) {
    const pack: Pack = openPack(current.bytes, pictures.bytes);
    if (!pack.needsPictures || !main) return { ...current, pack, pictures: pictures.bytes };
    pack.close();
  }

  const chosen: ChosenFile | undefined = main ?? files[0];
  if (!chosen) throw new Error("No file was chosen.");
  const pack: Pack = openPack(chosen.bytes, other?.bytes);
  return {
    pack,
    fileName: chosen.name,
    bytes: chosen.bytes,
    variant: pack.manifest.variants[0]?.id ?? "",
    pictures: pack.world ? other?.bytes : undefined,
  };
}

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
  /** Opens files. With asPictures, a pack may fill in the open world's pictures. */
  choose: (files: File[], asPictures: boolean) => void;
  setVariant: (variant: string) => void;
  remove: () => void;
  click: (item: number, button: ClickButton) => void;
};

function toApItem(item: Item, index: number): ApItem {
  return { index, id: item.id, name: item.name, player: item.sender.slot, flags: item.flags, location: item.locationId };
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
        setOpened({ pack: openPack(saved.bytes, saved.pictures), ...saved });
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
        slotName: self.name,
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
      world: pack.world,
      variant,
      // Served by this app, not fetched from the library's default CDN.
      python: new URL("/python/", window.location.href).href,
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

  const save = useCallback(
    ({ fileName, bytes, variant: chosen, pictures }: Opened): void => {
      savePack(game, { fileName, bytes, variant: chosen, pictures }).catch((): void => undefined);
    },
    [game],
  );

  const choose = useCallback(
    (files: File[], asPictures: boolean): void => {
      Promise.all(
        files.map(async (file: File): Promise<ChosenFile> => ({
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      )
        .then((chosen: ChosenFile[]): void => {
          const next: Opened = openFiles(chosen, opened, asPictures);
          show(next);
          save(next);
        })
        .catch((reason: unknown): void => {
          setPickError(reason instanceof Error ? reason.message : "Couldn't read this file.");
        });
    },
    [opened, save, show],
  );

  const setVariant = useCallback(
    (next: string): void => {
      if (!opened || next === opened.variant) return;
      const changed: Opened = { ...opened, variant: next };
      show(changed);
      save(changed);
    },
    [opened, save, show],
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
