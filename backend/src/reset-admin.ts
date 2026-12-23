import { AuditService } from "./audit/audit.service.js";
import { createAdmin } from "./auth/admin.js";
import { createAuth } from "./auth/auth.js";
import { readConfig, type Config } from "./config.js";
import { openDatabase } from "./database/database.js";

// For an admin who can't sign in anymore. The password is ADMIN_PASSWORD again,
// without two-step sign-in or passkeys, and everyone is signed out.
const config: Config = readConfig(process.env);
if (config.adminPassword === null) {
  throw new Error("Set ADMIN_PASSWORD first, and restart.");
}
const database = openDatabase(config.databaseUrl);
await database.deleteFrom("user").execute();
const audit = new AuditService(database);
await createAdmin(config, database, createAuth(config, database, audit));
await audit.record("website", "password.reset", "Admin");
await database.destroy();
