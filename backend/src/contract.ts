/**
 * What the API and the website send each other. The website imports these types
 * straight from here, so this file must not import anything.
 */

export const ROLES = ["user", "moderator", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 30;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

export type Account = {
  id: string;
  username: string;
  role: Role;
};

/** GET /api/account. Null when nobody is signed in. */
export type AccountResponse = { account: Account | null };

export type ManagedUser = Account & {
  blocked: boolean;
  /** ISO 8601. */
  createdAt: string;
};

/** GET /api/users?search=&page= */
export type UsersResponse = {
  users: ManagedUser[];
  /** How many match the search, over all pages. */
  total: number;
  pageSize: number;
};

/** PATCH /api/users/:id */
export type UserChange = { role?: Role; blocked?: boolean };

/** POST /api/users/:id/reset-password */
export type ResetPasswordResponse = { password: string };

/** The body of every failed request. */
export type ErrorResponse = { message: string };
