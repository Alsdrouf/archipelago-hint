import type { NextFunction, Request, RequestHandler, Response } from "express";

import type { ErrorResponse } from "../contract.js";

const READ_METHODS: readonly string[] = ["GET", "HEAD", "OPTIONS"];

/** Whether a request comes from a page of this site, and not from another one. */
export function isOwnOrigin(
  origin: string | undefined,
  host: string | undefined,
  siteOrigin: string,
): boolean {
  if (origin === undefined || !URL.canParse(origin)) return false;
  return origin === siteOrigin || new URL(origin).host === host;
}

/** Browsers always send where a change comes from, and pages can't fake it. */
export function requireOwnOrigin(siteOrigin: string): RequestHandler {
  return (
    request: Request,
    response: Response<ErrorResponse>,
    next: NextFunction,
  ): void => {
    if (
      READ_METHODS.includes(request.method) ||
      isOwnOrigin(request.get("origin"), forwardedHost(request), siteOrigin)
    ) {
      next();
      return;
    }
    response.status(403).json({
      message:
        "This request came from another address. Check the SITE_URL setting of the server.",
    });
  };
}

/** The host in the browser's address bar, as passed on by the website. */
function forwardedHost(request: Request): string | undefined {
  return request.get("x-forwarded-host") ?? request.get("host");
}
