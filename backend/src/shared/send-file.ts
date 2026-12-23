import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";

import type { Response as ExpressResponse } from "express";

/** Passes on a file from the runner. Always as a download, as anyone could have made it. */
export function sendFile(
  file: Response,
  name: string,
  response: ExpressResponse,
): void {
  response.attachment(name);
  response.setHeader("Content-Type", "application/octet-stream");
  response.setHeader("Cache-Control", "private, no-store");
  const length: string | null = file.headers.get("content-length");
  if (length !== null) response.setHeader("Content-Length", length);
  const body: Readable = Readable.fromWeb(
    file.body as ReadableStream<Uint8Array>,
  );
  body.on("error", (): void => void response.destroy());
  body.pipe(response);
}
