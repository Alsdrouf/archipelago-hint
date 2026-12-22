import "reflect-metadata";

import { Module, type DynamicModule } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { json } from "express";

import { INTERNAL_SECRET } from "../shared/internal.guard.js";
import { readRunnerConfig, type RunnerConfig } from "./config.js";
import { RoomContainers } from "./room-containers.js";
import { RoomFiles } from "./room-files.js";
import { RunnerController } from "./rooms.controller.js";

@Module({})
class RunnerModule {
  static with(config: RunnerConfig): DynamicModule {
    return {
      module: RunnerModule,
      controllers: [RunnerController],
      providers: [
        { provide: INTERNAL_SECRET, useValue: config.secret },
        { provide: RoomFiles, useValue: new RoomFiles(config.folder) },
        { provide: RoomContainers, useValue: new RoomContainers(config) },
      ],
    };
  }
}

const config: RunnerConfig = readRunnerConfig(process.env);
const app: NestExpressApplication =
  await NestFactory.create<NestExpressApplication>(
    RunnerModule.with(config),
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- NestJS documents plain options.
    { bodyParser: false },
  );
app.use(json({ limit: "64kb" }));
app.enableShutdownHooks();
await app.listen(config.port);
