import { Controller, Get, Inject } from "@nestjs/common";
import { sql, type Kysely } from "kysely";

import { Public } from "./auth/session.guard.js";
import { DATABASE, type Database } from "./database/database.js";

@Controller("health")
export class HealthController {
  constructor(@Inject(DATABASE) private readonly database: Kysely<Database>) {}

  @Public()
  @Get()
  async get(): Promise<{ ok: true }> {
    await sql`select 1`.execute(this.database);
    return { ok: true };
  }
}
