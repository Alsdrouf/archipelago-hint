import { Module, type DynamicModule } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import type { Kysely } from "kysely";

import { AccountController } from "./auth/account.controller.js";
import { AUTH, type Auth } from "./auth/auth.js";
import { SessionGuard } from "./auth/session.guard.js";
import { DATABASE, type Database } from "./database/database.js";
import { HealthController } from "./health.controller.js";
import { UsersController } from "./users/users.controller.js";
import { UsersService } from "./users/users.service.js";

@Module({})
export class AppModule {
  static with(database: Kysely<Database>, auth: Auth): DynamicModule {
    return {
      module: AppModule,
      controllers: [AccountController, HealthController, UsersController],
      providers: [
        { provide: DATABASE, useValue: database },
        { provide: AUTH, useValue: auth },
        { provide: APP_GUARD, useClass: SessionGuard },
        UsersService,
      ],
    };
  }
}
