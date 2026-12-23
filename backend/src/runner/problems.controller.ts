import { Controller, HttpCode, Inject, Post, UseGuards } from "@nestjs/common";

import { InternalGuard } from "../shared/internal.guard.js";
import { Problems } from "./problems.js";
import type { Problem } from "./protocol.js";

@Controller("problems")
@UseGuards(InternalGuard)
export class ProblemsController {
  constructor(@Inject(Problems) private readonly problems: Problems) {}

  @Post("take")
  @HttpCode(200)
  take(): Problem[] {
    return this.problems.take();
  }
}
