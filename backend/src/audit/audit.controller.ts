import { Controller, Get, Header, Inject, Query } from "@nestjs/common";
import * as z from "zod";

import { AllowRoles } from "../auth/session.guard.js";
import {
  AUDIT_KINDS,
  type AuditKind,
  type AuditResponse,
} from "../contract.js";
import { pageQuery } from "../shared/page-query.js";
import { parse } from "../shared/parse.js";
import { AuditService } from "./audit.service.js";

const listQuery = pageQuery.extend({
  kind: z.enum(Object.keys(AUDIT_KINDS) as AuditKind[]).optional(),
});

@Controller("audit")
@AllowRoles("admin")
export class AuditController {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@Query() query: unknown): Promise<AuditResponse> {
    const { search, page, kind } = parse(listQuery, query);
    return this.audit.list(search, kind ?? null, page);
  }
}
