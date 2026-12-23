import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import * as z from "zod";

import { AllowRoles, CurrentAccount } from "../auth/session.guard.js";
import {
  ROLES,
  type Account,
  type ResetPasswordResponse,
  type UserChange,
  type UsersResponse,
} from "../contract.js";
import { pageQuery } from "../shared/page-query.js";
import { parse } from "../shared/parse.js";
import { UsersService } from "./users.service.js";

const changeBody: z.ZodType<UserChange> = z
  .strictObject({
    role: z.enum(ROLES).optional(),
    blocked: z.boolean().optional(),
  })
  .refine(
    ({ role, blocked }: UserChange): boolean =>
      role !== undefined || blocked !== undefined,
  );

@Controller("users")
@AllowRoles("admin")
export class UsersController {
  constructor(@Inject(UsersService) private readonly users: UsersService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@Query() query: unknown): Promise<UsersResponse> {
    const { search, page } = parse(pageQuery, query);
    return this.users.list(search, page);
  }

  @Patch(":id")
  @HttpCode(204)
  change(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<void> {
    return this.users.change(account, id, parse(changeBody, body));
  }

  @Post(":id/reset-password")
  @Header("Cache-Control", "no-store")
  resetPassword(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
  ): Promise<ResetPasswordResponse> {
    return this.users.resetPassword(account, id);
  }

  @Delete(":id/two-factor")
  @HttpCode(204)
  turnOffTwoFactor(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
  ): Promise<void> {
    return this.users.turnOffTwoFactor(account, id);
  }

  @Delete(":id")
  @HttpCode(204)
  remove(
    @CurrentAccount() account: Account,
    @Param("id") id: string,
  ): Promise<void> {
    return this.users.remove(account, id);
  }
}
