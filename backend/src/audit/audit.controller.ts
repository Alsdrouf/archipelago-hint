import { Controller, Get, Header, Inject, Query } from "@nestjs/common";
import * as z from "zod";

import {
  AUDIT_KINDS,
  type AuditFilter,
  type AuditKind,
  type AuditResponse,
} from "../contract.js";
import { pageQuery } from "../shared/page-query.js";
import { parse } from "../shared/parse.js";
import { AuditService } from "./audit.service.js";

const FILTERS: AuditFilter[] = [
  "problems",
  ...(Object.keys(AUDIT_KINDS) as AuditKind[]),
];

const listQuery = pageQuery.extend({
  kind: z.enum(FILTERS).optional(),
});

@Controller("audit")
export class AuditController {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@Query() query: unknown): Promise<AuditResponse> {
    const { search, page, kind } = parse(listQuery, query);
    return this.audit.list(search, kind ?? null, page);
  }
}
