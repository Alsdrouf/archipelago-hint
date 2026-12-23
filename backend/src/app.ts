import type { Server } from "node:http";

import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { toNodeHandler } from "better-auth/node";
import { json } from "express";
import type { Kysely } from "kysely";

import { AppModule } from "./app.module.js";
import { AuditService } from "./audit/audit.service.js";
import { createAdmin } from "./auth/admin.js";
import { authPaths, createAuth, migrateAuth, type Auth } from "./auth/auth.js";
import { requireOwnOrigin } from "./auth/origin.js";
import type { Config } from "./config.js";
import { openDatabase, type Database } from "./database/database.js";
import { migrateDatabase } from "./database/migrations.js";
import { serveRoomSockets } from "./rooms/room-socket.js";
import { limitRequests, securityHeaders } from "./shared/protection.js";
import { ReportingLogger } from "./shared/reporting-logger.js";

export type RunningApp = { server: Server; close: () => Promise<void> };

/** Prepares the database and starts answering requests. */
export async function startApp(config: Config): Promise<RunningApp> {
  const database: Kysely<Database> = openDatabase(config.databaseUrl);
  const audit: AuditService = new AuditService(database);
  const auth: Auth = createAuth(config, database, audit);
  await migrateAuth(auth);
  await migrateDatabase(database);
  await createAdmin(config, database, auth);

  const app: NestExpressApplication =
    await NestFactory.create<NestExpressApplication>(
      AppModule.with(config, database, auth, audit),
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- NestJS documents plain options.
      {
        bodyParser: false,
        logger: new ReportingLogger(
          (source: string, problem: string): void =>
            void audit.count("website", "website.error", source, problem),
        ),
      },
    );
  app.disable("x-powered-by");
  // First, so that errors and Better Auth's answers have them too.
  app.use(securityHeaders(config.siteOrigin));
  app.setGlobalPrefix("api", { exclude: ["internal/*path"] });
  app.use("/api", limitRequests(audit));
  app.use("/api", requireOwnOrigin(config.siteOrigin));
  app.use(json({ limit: "1mb" }));
  const toRoute = (path: string): string => `/api/auth${path}`;
  const { get, post } = authPaths(config);
  const http = app.getHttpAdapter().getInstance();
  if (get.length > 0) http.get(get.map(toRoute), toNodeHandler(auth));
  http.post(post.map(toRoute), toNodeHandler(auth));
  serveRoomSockets(app.getHttpServer(), config);
  app.enableShutdownHooks();
  await app.listen(config.port);
  await audit.count("website", "website.start", "Website");
  return {
    server: app.getHttpServer(),
    close: async (): Promise<void> => {
      await app.close();
      await database.destroy();
    },
  };
}
