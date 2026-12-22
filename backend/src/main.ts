import "reflect-metadata";

import { startApp } from "./app.js";
import { readConfig } from "./config.js";

await startApp(readConfig(process.env));
