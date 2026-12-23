import { pipeline, type Readable } from "node:stream";

import type { Response } from "express";

/** Sends a file, and closes it too when the visitor stops the download. */
export function pipeTo(response: Response, file: Readable): void {
  // An error ends the connection, which is all that can be said by then.
  pipeline(file, response, (): void => undefined);
}
