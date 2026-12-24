import type { ErrorResponse } from "@api/contract";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Its message is for the person who uses the page. */
export class ShownError extends Error {}

/** A request that failed. */
export class ApiError extends ShownError {
  constructor(
    message: string,
    /** The HTTP status, or null when the server couldn't be reached. */
    readonly status: number | null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function isErrorResponse(value: unknown): value is ErrorResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "message" in value &&
    typeof value.message === "string"
  );
}

/** Asks this website's API. The caller says what the answer looks like. */
export async function callApi(
  method: Method,
  path: string,
  options: { body?: object; file?: File; signal?: AbortSignal } = {},
): Promise<unknown> {
  const { body, file, signal } = options;
  let response: Response;
  let text: string;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(signal && { signal }),
      ...(body && {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      ...(file && {
        headers: { "Content-Type": "application/zip" },
        body: file,
      }),
    });
    text = await response.text();
  } catch (error: unknown) {
    if (signal?.aborted) throw error;
    throw new ApiError("Couldn't reach the server. Try again.", null);
  }

  let answer: unknown = null;
  try {
    answer = text === "" ? null : JSON.parse(text);
  } catch {
    // Such as an error page of a proxy in between. Handled below.
  }
  if (!response.ok) {
    throw new ApiError(
      isErrorResponse(answer)
        ? answer.message
        : "Something went wrong on the server. Try again.",
      response.status,
    );
  }
  return answer;
}

export function errorMessage(error: unknown): string {
  return error instanceof ShownError ? error.message : "Something went wrong.";
}

/** Where the admin can download a ROM. */
export const romFileUrl = (id: string): string =>
  `/api/roms/${encodeURIComponent(id)}/file`;
