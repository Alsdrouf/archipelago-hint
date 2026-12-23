import {
  AUDIT_ACTORS,
  AUDIT_KINDS,
  AUDIT_PROBLEMS,
  type AuditAction,
  type AuditActor,
  type AuditKind,
  type AuditQuery,
} from "@api/contract";

import {
  buildQuery,
  createQueryContext,
  type BuiltQuery,
  type FilterSubject,
  type QueryContext,
  type QueryField,
  type QueryOption,
  type QueryValue,
} from "@/lib/hint-query";

export const ACTIONS: Record<AuditAction, string> = {
  "room.create": "Room created",
  "room.import": "Room created from a file",
  "room.change": "Room changed",
  "room.generate": "Game generation started",
  "room.generate-failed": "Game generation failed",
  "room.cancel": "Game generation stopped",
  "room.reopen": "Back to the lobby",
  "room.start": "Room started",
  "room.stop": "Room stopped",
  "room.restart": "Room restarted",
  "room.command": "Console command",
  "room.discord": "Discord changed",
  "room.back-up": "Backup made",
  "room.restore": "Backup restored",
  "room.open": "Kept room opened",
  "room.delete": "Room deleted",
  "room.crash": "Room crashed",
  "player.add": "Settings added",
  "player.change": "Settings changed",
  "player.remove": "Settings removed",
  "player.lock": "Password of a player set",
  "player.unlock": "Password of a player removed",
  "player.command": "Command",
  "apworld.add": "Game file sent",
  "apworld.approve": "Game file approved",
  "apworld.refuse": "Game file refused",
  "apworld.remove": "Game file removed",
  "rom.add": "ROM added",
  "rom.remove": "ROM removed",
  "sign-in": "Signed in",
  "sign-in.password": "Right password, then asked for the code",
  "sign-in.failed": "Sign-in failed",
  "sign-in.blocked": "Blocked after too many wrong passwords",
  "password.change": "Password changed",
  "password.reset": "Password reset on the server",
  "two-factor.on": "Two-step sign-in turned on",
  "two-factor.off": "Two-step sign-in turned off",
  "two-factor.codes": "New backup codes made",
  "passkey.add": "Passkey added",
  "passkey.remove": "Passkey removed",
  "requests.blocked": "Blocked after too many requests",
  "website.start": "Website started",
  "website.error": "Something went wrong",
};

export const ACTORS: Record<AuditActor, string> = {
  admin: "Admin",
  player: "Player",
  visitor: "Visitor",
  website: "Website",
};

/** Not red, which is for problems. Dark enough to read on white, and the reverse. */
const actorColor = (light: string, dark: string): string =>
  `light-dark(var(--mantine-color-${light}), var(--mantine-color-${dark}))`;
export const ACTOR_COLORS: Record<AuditActor, string> = {
  admin: actorColor("grape-8", "grape-4"),
  player: actorColor("teal-9", "teal-4"),
  visitor: actorColor("orange-9", "orange-4"),
  website: actorColor("blue-8", "blue-4"),
};

const ALL_ACTIONS = Object.keys(ACTIONS) as AuditAction[];

const WHO: Record<"any" | AuditActor, string> = {
  any: "Everyone",
  admin: "Whoever knows the password",
  player: "Someone in a room",
  visitor: "Someone who isn't known",
  website: "It happened by itself",
};

const KINDS: Record<AuditKind, string> = {
  rooms: "Rooms and what is done with them",
  players: "Settings and passwords of players",
  commands: "What players type with !",
  games: "Game files and ROMs",
  security: "Sign-ins and passwords",
  website: "Starts and errors",
};
/** What can happen in a room. */
const ROOM_KINDS: readonly AuditKind[] = ["rooms", "players", "commands"];

/**
 * A filter of the logs. There are too many entries to look through them here, so it
 * becomes a part of what the API is asked. Null when the value can never be right.
 */
type AuditField = Omit<QueryField, "test"> & {
  ask: (text: string) => AuditQuery | null;
};

const startsWith = (value: string, text: string): boolean =>
  value.toLowerCase().startsWith(text.toLowerCase());

const toOptions = (values: Record<string, string>): QueryOption[] =>
  Object.entries(values).map(([value, description]): QueryOption => ({
    value,
    description,
  }));

function findActions(text: string): AuditAction[] {
  return ALL_ACTIONS.filter((action: AuditAction): boolean =>
    ACTIONS[action].toLowerCase().includes(text.toLowerCase()),
  );
}

function getFields(isInRoom: boolean, names: readonly string[]): AuditField[] {
  const kinds: AuditKind[] = (Object.keys(KINDS) as AuditKind[]).filter(
    (kind: AuditKind): boolean =>
      isInRoom ? ROOM_KINDS.includes(kind) : kind !== "commands",
  );
  const actions: AuditAction[] = kinds.flatMap(
    (kind: AuditKind): readonly AuditAction[] => AUDIT_KINDS[kind],
  );
  return [
    {
      name: "who",
      description: "Who did it",
      values: (): QueryOption[] => [
        ...toOptions(WHO),
        ...names.map((value: string): QueryOption => ({
          value,
          description: "A player of this room",
        })),
      ],
      ask: (who: string): AuditQuery => ({ who }),
      describe: ({ text }: QueryValue): FilterSubject => {
        const actor: AuditActor | undefined = AUDIT_ACTORS.find(
          (one: AuditActor): boolean => one === text.toLowerCase(),
        );
        return actor
          ? { type: "color", color: ACTOR_COLORS[actor] }
          : { type: "other" };
      },
    },
    {
      name: "what",
      description: "What happened",
      values: (): QueryOption[] => [
        { value: "any", description: "Everything" },
        ...actions.map((action: AuditAction): QueryOption => ({
          value: ACTIONS[action],
        })),
      ],
      ask: (text: string): AuditQuery | null => {
        if (text.toLowerCase() === "any") return { all: [] };
        const found: AuditAction[] = findActions(text);
        return found.length > 0 ? { actions: found } : null;
      },
    },
    {
      name: "about",
      description: "What it has to do with",
      values: (): QueryOption[] =>
        kinds.map((kind: AuditKind): QueryOption => ({
          value: kind,
          description: KINDS[kind],
        })),
      ask: (text: string): AuditQuery | null => {
        const kind: AuditKind | undefined = kinds.find(
          (one: AuditKind): boolean => startsWith(one, text),
        );
        return kind ? { actions: [...AUDIT_KINDS[kind]] } : null;
      },
    },
    {
      name: "isProblem",
      description: "Whether something went wrong",
      values: (): QueryOption[] =>
        toOptions({ true: "Something went wrong", false: "All went well" }),
      ask: (text: string): AuditQuery | null => {
        const problems: AuditQuery = { actions: [...AUDIT_PROBLEMS] };
        if (startsWith("true", text)) return problems;
        return startsWith("false", text) ? { not: problems } : null;
      },
    },
    {
      name: "name",
      description: "The room, player, file or address",
      values: (): QueryOption[] =>
        names.map((value: string): QueryOption => ({ value })),
      ask: (name: string): AuditQuery => ({ name }),
    },
    {
      name: "detail",
      description: "The text under the name",
      values: (): QueryOption[] => [],
      ask: (detail: string): AuditQuery => ({ detail }),
    },
  ];
}

/** Finds the filters of a context, which only knows how to test values. */
const asks: WeakMap<QueryField, AuditField["ask"]> = new WeakMap<
  QueryField,
  AuditField["ask"]
>();

/** For the logs of the website, or of a room with these players. */
export function createAuditContext(
  isInRoom: boolean,
  names: readonly string[] = [],
): QueryContext {
  const fields: QueryField[] = getFields(isInRoom, names).map(
    ({ ask, ...rest }: AuditField): QueryField => {
      const field: QueryField = {
        ...rest,
        // Only tells whether the value can be right.
        test: ({ text }: QueryValue) =>
          ask(text) === null ? null : (): boolean => true,
      };
      asks.set(field, ask);
      return field;
    },
  );
  return createQueryContext(
    [],
    { slot: 0, name: "", alias: "" },
    { fields, texts: (): string[] => [] },
  );
}

/** What to ask the API for a query, as JSON. It must be a complete one. */
export function toAuditQuery(text: string, context: QueryContext): string {
  const built: BuiltQuery<AuditQuery> = buildQuery<AuditQuery>(text, context, {
    all: (all: AuditQuery[]): AuditQuery => ({ all }),
    some: (some: AuditQuery[]): AuditQuery => ({ some }),
    not: (not: AuditQuery): AuditQuery => ({ not }),
    // The API doesn't know how this page calls what happened.
    word: (word: string): AuditQuery => ({
      some: [{ text: word }, { actions: findActions(word) }],
    }),
    filter: (
      field: QueryField,
      { text: value }: QueryValue,
    ): AuditQuery | null => asks.get(field)?.(value) ?? null,
  });
  // Only when the address of the page has something else in it.
  return JSON.stringify(built.ok ? built.result : { all: [] });
}
