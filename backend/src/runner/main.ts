import "reflect-metadata";

import { Module, type DynamicModule } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { json } from "express";

import { INTERNAL_SECRET } from "../shared/internal.guard.js";
import { readRunnerConfig, type RunnerConfig } from "./config.js";
import { Games } from "./games.js";
import { LibraryController } from "./library.controller.js";
import { Library } from "./library.js";
import { RoomContainers } from "./room-containers.js";
import { RoomFiles } from "./room-files.js";
import { RunnerController } from "./rooms.controller.js";
import { Uploads } from "./uploads.js";

@Module({})
class RunnerModule {
  static with(config: RunnerConfig): DynamicModule {
    const files: RoomFiles = new RoomFiles(config.folder);
    const containers: RoomContainers = new RoomContainers(config);
    const library: Library = new Library(config, containers);
    return {
      module: RunnerModule,
      controllers: [LibraryController, RunnerController],
      providers: [
        { provide: INTERNAL_SECRET, useValue: config.secret },
        { provide: RoomFiles, useValue: files },
        { provide: RoomContainers, useValue: containers },
        {
          provide: Games,
          useValue: new Games(config, files, containers, library),
        },
        { provide: Library, useValue: library },
        {
          provide: Uploads,
          useValue: new Uploads(config, files, containers, library),
        },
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
// The settings of all players together. They come from the API.
app.use(json({ limit: "64mb" }));
app.enableShutdownHooks();
await app.listen(config.port);
