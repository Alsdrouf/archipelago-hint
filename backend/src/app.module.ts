import { Module, type DynamicModule } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import type { Kysely } from "kysely";

import { AddedGamesController } from "./added-games/added-games.controller.js";
import { AddedGamesService } from "./added-games/added-games.service.js";
import { AuditController } from "./audit/audit.controller.js";
import { AuditService } from "./audit/audit.service.js";
import { AccountController } from "./auth/account.controller.js";
import { AUTH, type Auth } from "./auth/auth.js";
import { SessionGuard } from "./auth/session.guard.js";
import { SignInMethodsService } from "./auth/sign-in-methods.service.js";
import { CONFIG, type Config } from "./config.js";
import { DATABASE, type Database } from "./database/database.js";
import { HealthController } from "./health.controller.js";
import { GatewayController } from "./rooms/gateway.controller.js";
import { LobbyController } from "./rooms/lobby.controller.js";
import { LobbyService } from "./rooms/lobby.service.js";
import { RoomsController } from "./rooms/rooms.controller.js";
import { RoomsService } from "./rooms/rooms.service.js";
import { RunnerClient } from "./rooms/runner-client.js";
import { INTERNAL_SECRET } from "./shared/internal.guard.js";
import { UsersController } from "./users/users.controller.js";
import { UsersService } from "./users/users.service.js";

@Module({})
export class AppModule {
  static with(
    config: Config,
    database: Kysely<Database>,
    auth: Auth,
  ): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        AccountController,
        AddedGamesController,
        AuditController,
        GatewayController,
        HealthController,
        LobbyController,
        RoomsController,
        UsersController,
      ],
      providers: [
        { provide: CONFIG, useValue: config },
        { provide: DATABASE, useValue: database },
        { provide: AUTH, useValue: auth },
        { provide: INTERNAL_SECRET, useValue: config.rooms.secret },
        { provide: APP_GUARD, useClass: SessionGuard },
        AddedGamesService,
        AuditService,
        LobbyService,
        RoomsService,
        RunnerClient,
        SignInMethodsService,
        UsersService,
      ],
    };
  }
}
