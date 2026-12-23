import "reflect-metadata";

import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";

import { Client } from "pg";

import { startApp, type RunningApp } from "../src/app.js";
import type { Config } from "../src/config.js";
import type {
  AccountResponse,
  ManagedUser,
  UsersResponse,
} from "../src/contract.js";

// Runs against a real PostgreSQL server, in a database of its own.
const SERVER: string =
  process.env.TEST_DATABASE_URL ??
  "postgres://postgres:test@127.0.0.1:55432/postgres";
const NAME = `test_${String(Date.now())}_${String(process.pid)}`;
export const SITE = "https://hints.example.com";
export const ADMIN = { username: "TheAdmin", password: "admin-password-1" };

const databaseUrl: URL = new URL(SERVER);
databaseUrl.pathname = `/${NAME}`;
export const config: Config = {
  port: 0,
  databaseUrl: databaseUrl.href,
  authSecret: "a-secret-that-is-only-for-the-tests!",
  siteOrigin: SITE,
  firstAdmin: ADMIN,
  rooms: {
    addresses: {
      domain: "play.example.com",
      firstPort: 28000,
      lastPort: 28001,
    },
    secret: "only-for-the-tests-of-this-project!",
    runnerUrl: "http://127.0.0.1:9",
    gatewayHost: "127.0.0.1",
    sleepAfterMinutes: 0,
  },
};

async function onServer(command: string): Promise<void> {
  const client: Client = new Client({ connectionString: SERVER });
  await client.connect();
  await client.query(command);
  await client.end();
}

let app: RunningApp;
let address = 0;

/** A browser with its own cookies. Each has its own address, unless one is given. */
export class Visitor {
  private cookie = "";
  constructor(
    private readonly ip: string = `10.0.0.${String((address += 1))}`,
  ) {}

  async send(
    method: string,
    path: string,
    body?: unknown,
    origin: string | null = SITE,
  ): Promise<Response> {
    const response: Response = await fetch(`${apiUrl()}/api${path}`, {
      method,
      headers: {
        "x-client-address": this.ip,
        ...(origin !== null && { origin }),
        ...(this.cookie && { cookie: this.cookie }),
        ...(body !== undefined && {
          "content-type":
            typeof body === "string" ? "application/zip" : "application/json",
        }),
      },
      ...(body !== undefined && {
        // Text stands for a file.
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    });
    for (const cookie of response.headers.getSetCookie()) {
      this.cookie = cookie.split(";", 1)[0] ?? "";
    }
    return response;
  }

  async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response: Response = await this.send(method, path, body);
    const text: string = await response.text();
    assert.equal(response.status, 200, `${method} ${path}: ${text}`);
    return JSON.parse(text) as T;
  }

  signUp(username: string, password = "user-password-1"): Promise<Response> {
    return this.send("POST", "/auth/sign-up/email", { username, password });
  }

  signIn(username: string, password = "user-password-1"): Promise<Response> {
    return this.send("POST", "/auth/sign-in/username", { username, password });
  }

  async account(): Promise<AccountResponse["account"]> {
    return (await this.json<AccountResponse>("GET", "/account")).account;
  }
}

export const admin: Visitor = new Visitor();

export async function find(username: string): Promise<ManagedUser> {
  const { users }: UsersResponse = await admin.json<UsersResponse>(
    "GET",
    `/users?search=${encodeURIComponent(username)}`,
  );
  const user: ManagedUser | undefined = users.find(
    (one: ManagedUser): boolean => one.username === username,
  );
  assert.ok(user, `${username} is not listed`);
  return user;
}

export async function newUser(
  username: string,
): Promise<[Visitor, ManagedUser]> {
  const visitor: Visitor = new Visitor();
  assert.equal((await visitor.signUp(username)).status, 200);
  return [visitor, await find(username)];
}

export async function moderator(name: string): Promise<Visitor> {
  const [visitor, { id }] = await newUser(name);
  assert.equal(
    (await admin.send("PATCH", `/users/${id}`, { role: "moderator" })).status,
    204,
  );
  return visitor;
}

/** Starts the API with an empty database, and signs the admin in. */
export async function startSite(
  rooms: Partial<Config["rooms"]> = {},
): Promise<void> {
  await onServer(`create database ${NAME}`);
  app = await startApp({ ...config, rooms: { ...config.rooms, ...rooms } });
  assert.equal(
    (await admin.signIn(ADMIN.username, ADMIN.password)).status,
    200,
  );
}

export async function stopSite(): Promise<void> {
  await app.close();
  await onServer(`drop database ${NAME} with (force)`);
}

/** The address of the API itself, as its other servers reach it. */
export function apiUrl(): string {
  const { port } = app.server.address() as AddressInfo;
  return `http://127.0.0.1:${String(port)}`;
}
