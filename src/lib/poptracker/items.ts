import {
  asArray,
  asBoolean,
  asNumber,
  asString,
  isObject,
  splitCodes,
} from "@/lib/poptracker/json";
import type {
  ClickButton,
  JsonObject,
  JsonValue,
  PackImage,
} from "@/lib/poptracker/types";

type ItemType =
  | "toggle"
  | "static"
  | "consumable"
  | "progressive"
  | "progressive_toggle"
  | "composite_toggle"
  | "toggle_badged";

const ITEM_TYPES: readonly ItemType[] = [
  "toggle",
  "static",
  "consumable",
  "progressive",
  "progressive_toggle",
  "composite_toggle",
  "toggle_badged",
];

type Stage = {
  name: string;
  image: PackImage | null;
  disabledImage: PackImage | null;
  /** With the codes of earlier stages when the pack asks for that. */
  codes: Set<string>;
};

type CompositeImage = { left: boolean; right: boolean; image: PackImage | null };

/** An item from the pack's JSON, with its state. */
export type JsonItem = {
  id: number;
  name: string;
  type: ItemType;
  /** Toggles and the like have one stage. */
  stages: Stage[];
  allowDisabled: boolean;
  loop: boolean;
  baseItem: string;
  leftItem: string;
  rightItem: string;
  composite: CompositeImage[];
  allCodes: Set<string>;
  active: boolean;
  stage: number;
  count: number;
  min: number;
  max: number;
  increment: number;
  decrement: number;
  badge: string;
  badgeColor: string;
  /** Set by a script until the state changes. */
  icon: string | null;
};

function joinMods(...mods: string[]): string {
  return mods.filter((mod: string): boolean => mod !== "").join(",");
}

function image(path: string, mods: string): PackImage | null {
  return path === "" ? null : { path, mods };
}

/** A picture for "on", and one for "off" that is greyed out by default. */
function stageImages(source: JsonObject): Pick<Stage, "image" | "disabledImage"> {
  const img: string = asString(source.img);
  const mods: string = asString(source.img_mods);
  const disabledMods: string =
    source.disabled_img_mods === undefined
      ? joinMods(mods, "@disabled")
      : asString(source.disabled_img_mods);
  return {
    image: image(img, mods),
    disabledImage: image(asString(source.disabled_img, img), disabledMods),
  };
}

function readStages(source: JsonObject): Stage[] {
  const stages: Stage[] = [];
  let inherited: Set<string> = new Set<string>();
  for (const raw of asArray(source.stages)) {
    if (!isObject(raw)) continue;
    const own: string[] = splitCodes(raw.codes);
    const codes: Set<string> = asBoolean(raw.inherit_codes, true)
      ? new Set<string>([...inherited, ...own])
      : new Set<string>(own);
    stages.push({
      name: asString(raw.name, asString(source.name)),
      ...stageImages(raw),
      codes,
    });
    inherited = codes;
  }
  return stages;
}

/** Reads one entry of an items file, or null when it isn't an item. */
export function readItem(id: number, raw: JsonValue): JsonItem | null {
  if (!isObject(raw)) return null;
  const type: ItemType | undefined = ITEM_TYPES.find(
    (known: ItemType): boolean => known === raw.type,
  );
  if (type === undefined) return null;

  const isStaged: boolean = type === "progressive" || type === "progressive_toggle";
  const stages: Stage[] = isStaged
    ? readStages(raw)
    : [
        {
          name: asString(raw.name),
          ...stageImages(raw),
          codes: new Set<string>(splitCodes(raw.codes)),
        },
      ];
  if (stages.length === 0) return null;

  const composite: CompositeImage[] = asArray(raw.images)
    .filter(isObject)
    .map(
      (entry: JsonObject): CompositeImage => ({
        left: asBoolean(entry.left, false),
        right: asBoolean(entry.right, false),
        image: image(asString(entry.img), asString(entry.img_mods)),
      }),
    );
  const allCodes: Set<string> = new Set<string>(splitCodes(raw.codes));
  for (const stage of stages) for (const code of stage.codes) allCodes.add(code);

  const min: number = asNumber(raw.min_quantity, 0);
  const allowDisabled: boolean =
    type === "progressive" ? asBoolean(raw.allow_disabled, true) : false;
  const stage: number = Math.min(
    Math.max(asNumber(raw.initial_stage_idx, 0), 0),
    stages.length - 1,
  );
  return {
    id,
    name: asString(raw.name),
    type,
    stages,
    allowDisabled,
    loop: asBoolean(raw.loop, false),
    baseItem: asString(raw.base_item),
    leftItem: asString(raw.item_left),
    rightItem: asString(raw.item_right),
    composite,
    allCodes,
    active:
      type === "static" ||
      (type === "progressive" && !allowDisabled) ||
      asBoolean(raw.initial_active_state, false) ||
      (type === "progressive" && asNumber(raw.initial_stage_idx, 0) > 0),
    stage,
    count: Math.max(asNumber(raw.initial_quantity, 0), min),
    min,
    max: asNumber(raw.max_quantity, 0),
    increment: asNumber(raw.increment, 1),
    decrement: asNumber(raw.decrement, 1),
    badge: "",
    badgeColor: "",
    icon: null,
  };
}

/** Items always have a stage: reading them drops those without. */
function currentStage(item: JsonItem): Stage {
  return item.stages[item.stage] ?? (item.stages[0] as Stage);
}

/** How many of a code an item gives right now. */
export function providedCount(item: JsonItem, code: string): number {
  if (!item.allCodes.has(code)) return 0;
  switch (item.type) {
    case "static":
      return 1;
    case "consumable":
      return Math.max(item.count, 0);
    case "progressive":
    case "progressive_toggle":
      if (!item.active) return 0;
      return currentStage(item).codes.has(code) ? 1 : 0;
    case "composite_toggle":
      return 0;
    default:
      return item.active ? 1 : 0;
  }
}

function clampCount(item: JsonItem, count: number): number {
  const atLeast: number = Math.max(count, item.min);
  // PopTracker has no upper limit when the max is below the min.
  return item.max >= item.min && item.max > 0 ? Math.min(atLeast, item.max) : atLeast;
}

/** Reads a property that a pack's Lua asks for. */
export function getItemProperty(item: JsonItem, property: string): JsonValue | undefined {
  switch (property) {
    case "Active":
      return item.type === "consumable" ? item.count > 0 : item.active;
    case "CurrentStage":
      return item.stage;
    case "AcquiredCount":
      return item.count;
    case "MinCount":
      return item.min;
    case "MaxCount":
      return item.max;
    case "Increment":
      return item.increment;
    case "Decrement":
      return item.decrement;
    case "Type":
      return item.type;
    case "Name":
      return item.name;
    case "BadgeText":
      return item.badge;
    case "BadgeTextColor":
      return item.badgeColor;
    case "Icon":
      return item.icon ?? "";
    default:
      return undefined;
  }
}

/** Changes a property for a pack's Lua. Returns whether the state changed. */
export function setItemProperty(
  item: JsonItem,
  property: string,
  value: JsonValue | undefined,
): boolean {
  const before: string = itemSignature(item);
  switch (property) {
    case "Active":
      if (item.type === "static") break;
      if (item.type === "progressive" && !item.allowDisabled) break;
      item.active = value === true;
      break;
    case "CurrentStage":
      item.stage = Math.min(
        Math.max(Math.trunc(asNumber(value, 0)), 0),
        item.stages.length - 1,
      );
      break;
    case "AcquiredCount":
      item.count = clampCount(item, Math.trunc(asNumber(value, 0)));
      break;
    case "MinCount":
      item.min = asNumber(value, item.min);
      break;
    case "MaxCount":
      item.max = asNumber(value, item.max);
      break;
    case "Increment":
      item.increment = asNumber(value, item.increment);
      break;
    case "Decrement":
      item.decrement = asNumber(value, item.decrement);
      break;
    case "BadgeText":
      item.badge = asString(value);
      break;
    case "BadgeTextColor":
      item.badgeColor = asString(value);
      break;
    case "Icon":
      item.icon = asString(value) === "" ? null : asString(value);
      return before !== itemSignature(item);
    default:
      return false;
  }
  const changed: boolean = before !== itemSignature(item);
  // PopTracker keeps a script's icon only until the state changes.
  if (changed) item.icon = null;
  return changed;
}

/** What a click on the item does when the player tracks it by hand. */
export function clickItem(
  item: JsonItem,
  button: ClickButton,
  find: (code: string) => JsonItem | undefined,
): JsonItem[] {
  const forward: boolean = button === "left";
  switch (item.type) {
    case "static":
      return [];
    case "consumable":
      item.count = clampCount(
        item,
        item.count + (forward ? item.increment : -item.decrement),
      );
      break;
    case "progressive": {
      const last: number = item.stages.length - 1;
      if (forward) {
        if (item.allowDisabled && !item.active) item.active = true;
        else if (item.stage < last) item.stage += 1;
        else if (item.loop) {
          item.stage = 0;
          if (item.allowDisabled) item.active = false;
        }
      } else if (item.allowDisabled && item.active && item.stage === 0) {
        item.active = false;
      } else if (item.stage > 0) item.stage -= 1;
      else if (item.loop) {
        item.stage = last;
        item.active = true;
      }
      break;
    }
    case "composite_toggle": {
      const linked: JsonItem | undefined = find(forward ? item.leftItem : item.rightItem);
      if (!linked) return [];
      linked.active = !linked.active;
      linked.icon = null;
      return [linked];
    }
    default:
      item.active = !item.active;
  }
  item.icon = null;
  return [item];
}

/** Changes whenever anything that the player sees about the item changes. */
export function itemSignature(item: JsonItem): string {
  return [
    item.active,
    item.stage,
    item.count,
    item.min,
    item.max,
    item.badge,
    item.badgeColor,
    item.icon,
  ].join("|");
}

/** The picture of a JSON item in its current state. */
export function itemImage(
  item: JsonItem,
  find: (code: string) => JsonItem | undefined,
): PackImage | null {
  if (item.icon !== null) {
    const [path = "", ...mods] = item.icon.split("\n");
    return image(path, mods.join(","));
  }
  const stage: Stage = currentStage(item);
  switch (item.type) {
    case "static":
      return stage.image;
    case "consumable":
      return item.count > 0 ? stage.image : stage.disabledImage;
    case "composite_toggle": {
      const left: boolean = find(item.leftItem)?.active ?? false;
      const right: boolean = find(item.rightItem)?.active ?? false;
      return (
        item.composite.find(
          (entry: CompositeImage): boolean => entry.left === left && entry.right === right,
        )?.image ?? stage.image
      );
    }
    case "toggle_badged": {
      const base: JsonItem | undefined = find(item.baseItem);
      const below: PackImage | null = base ? itemImage(base, find) : null;
      if (!below) return item.active ? stage.image : null;
      if (!item.active || !stage.image) return below;
      return {
        path: below.path,
        mods: joinMods(below.mods, `overlay|${stage.image.path}`),
      };
    }
    default:
      return item.active ? stage.image : stage.disabledImage;
  }
}

/** The name, with the stage's name for staged items. */
export function itemName(item: JsonItem): string {
  return currentStage(item).name || item.name;
}

/** The number shown over consumables. */
export function itemBadge(item: JsonItem): string {
  if (item.badge !== "") return item.badge;
  return item.type === "consumable" && item.count > 0 ? String(item.count) : "";
}
