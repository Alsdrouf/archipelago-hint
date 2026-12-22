import * as z from "zod";

import { readSettings, secret } from "../shared/settings.js";

export type RunnerConfig = {
  port: number;
  secret: string;
  dockerSocket: string;
  /** The image of a room, with Archipelago's server. */
  image: string;
  /** The Docker volume with the rooms, and where it is in this container. */
  volume: string;
  folder: string;
  /** Where the rooms are, together with the gateway. */
  network: string;
  /** Before the names of the containers, to tell installations apart. */
  prefix: string;
  memoryMb: number;
  /** The image with all of Archipelago, which makes games. */
  generatorImage: string;
  generatorMemoryMb: number;
};

const schema = z.object({
  PORT: z.coerce.number().int().default(4001),
  INTERNAL_SECRET: secret,
  DOCKER_SOCKET: z.string().default("/var/run/docker.sock"),
  ROOM_IMAGE: z.string().min(1),
  ROOMS_VOLUME: z.string().min(1),
  ROOMS_FOLDER: z.string().default("/rooms"),
  ROOMS_NETWORK: z.string().min(1),
  ROOM_PREFIX: z.string().regex(/^[a-zA-Z0-9][\w.-]*$/),
  GENERATOR_IMAGE: z.string().min(1),
  GENERATOR_MEMORY_MB: z.coerce.number().int().min(512).default(2048),
  ROOM_MEMORY_MB: z.coerce.number().int().min(64).default(512),
});

export function readRunnerConfig(env: NodeJS.ProcessEnv): RunnerConfig {
  const values = readSettings(schema, env);
  return {
    port: values.PORT,
    secret: values.INTERNAL_SECRET,
    dockerSocket: values.DOCKER_SOCKET,
    image: values.ROOM_IMAGE,
    volume: values.ROOMS_VOLUME,
    folder: values.ROOMS_FOLDER,
    network: values.ROOMS_NETWORK,
    prefix: values.ROOM_PREFIX,
    memoryMb: values.ROOM_MEMORY_MB,
    generatorImage: values.GENERATOR_IMAGE,
    generatorMemoryMb: values.GENERATOR_MEMORY_MB,
  };
}
