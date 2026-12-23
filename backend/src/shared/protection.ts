import type { NextFunction, Request, RequestHandler, Response } from "express";
import helmet from "helmet";

import type { AuditService } from "../audit/audit.service.js";
import { CLIENT_ADDRESS_HEADER } from "../auth/request-rules.js";
import type { ErrorResponse } from "../contract.js";
import { networkOf } from "./address.js";
import { AddressLimit } from "./address-limit.js";

const HALF_YEAR_SECONDS: number = 180 * 24 * 60 * 60;
/** Far more than a few people with a few open pages each need. */
const MAX_REQUESTS = 1000;
const REQUESTS_MS = 60_000;

/** Headers for answers that are only data or downloads, and never a page. */
export function securityHeaders(siteOrigin: string): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    xFrameOptions: { action: "deny" },
    // Not for other names under this one, which may be something else entirely.
    strictTransportSecurity: siteOrigin.startsWith("https:") && {
      maxAge: HALF_YEAR_SECONDS,
      includeSubDomains: false,
    },
  }) as RequestHandler;
}

/** Keeps one visitor from using up the server for everyone. */
export function limitRequests(audit: AuditService): RequestHandler {
  const limit: AddressLimit = new AddressLimit(MAX_REQUESTS, REQUESTS_MS);
  return (
    request: Request,
    response: Response<ErrorResponse>,
    next: NextFunction,
  ): void => {
    // Only missing for the health check, as the website always sets it.
    const address: string | undefined = request.get(CLIENT_ADDRESS_HEADER);
    if (!address) {
      next();
      return;
    }
    if (limit.isReached(address)) {
      response
        .status(429)
        .setHeader("Retry-After", REQUESTS_MS / 1000)
        .json({ message: "Too many requests. Try again in a minute." });
      return;
    }
    limit.count(address);
    // Only once, as the next ones are refused without any work.
    if (limit.isReached(address)) {
      void audit.count("visitor", "requests.blocked", networkOf(address));
    }
    next();
  };
}
