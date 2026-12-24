import { createHash, randomBytes } from "node:crypto";

import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { Request, Response } from "express";

/** Who sent a request. Players have no account. */
export type Viewer = {
  isAdmin: boolean;
  /**
   * Their browser, or null when it never added anything. This is a hash of what
   * the browser keeps, so it doesn't allow anyone to act as them.
   */
  playerId: string | null;
  /** What its browser got for the password of a room. See RoomsService.unlock. */
  roomKey: string | null;
  address: string;
};

const COOKIE = "archipelago-hint.player";
const ROOM_COOKIE = "archipelago-hint.room";
const KEEP_MS: number = 400 * 24 * 60 * 60 * 1000;
const KEY = /^[\w-]{43}$/;

const toId = (key: string): string =>
  createHash("sha256").update(key).digest("base64url");

function readKey(request: Request, name: string): string | null {
  const key: string | undefined = request.headers.cookie
    ?.split(/; */)
    .find((cookie: string): boolean => cookie.startsWith(`${name}=`))
    ?.slice(name.length + 1);
  return key !== undefined && KEY.test(key) ? key : null;
}

export function readPlayerId(request: Request): string | null {
  const key: string | null = readKey(request, COOKIE);
  return key === null ? null : toId(key);
}

export const readRoomKey = (request: Request): string | null =>
  readKey(request, ROOM_COOKIE);

function keep(
  response: Response,
  name: string,
  key: string,
  isSecure: boolean,
): void {
  response.cookie(name, key, {
    httpOnly: true,
    maxAge: KEEP_MS,
    path: "/",
    sameSite: "lax",
    secure: isSecure,
  });
}

/** Lets this browser see the room without asking for its password again. */
export const rememberRoom = (
  response: Response,
  key: string,
  isSecure: boolean,
): void => keep(response, ROOM_COOKIE, key, isSecure);

/** Lets this browser be recognized later. Returns its new id. */
export function rememberPlayer(response: Response, isSecure: boolean): string {
  const key: string = randomBytes(32).toString("base64url");
  keep(response, COOKIE, key, isSecure);
  return toId(key);
}

export type RequestWithViewer = Request & { viewer?: Viewer };

export const CurrentViewer: () => ParameterDecorator = createParamDecorator(
  (_: unknown, context: ExecutionContext): Viewer =>
    context.switchToHttp().getRequest<RequestWithViewer>().viewer ?? {
      isAdmin: false,
      playerId: null,
      roomKey: null,
      address: "",
    },
);
