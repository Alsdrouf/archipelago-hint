import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_MAX,
  USERNAME_MIN,
  USERNAME_PATTERN,
} from "@api/contract";

import type { AccountField } from "@/components/account-form";

export const required =
  (message: string): ((value: string) => string | null) =>
  (value: string): string | null =>
    value.trim() === "" ? message : null;

function checkNewPassword(value: string): string | null {
  if (value.length < PASSWORD_MIN) {
    return `Use at least ${String(PASSWORD_MIN)} characters.`;
  }
  return value.length > PASSWORD_MAX
    ? `Use at most ${String(PASSWORD_MAX)} characters.`
    : null;
}

function checkNewUsername(value: string): string | null {
  if (value.length < USERNAME_MIN || value.length > USERNAME_MAX) {
    return `Use ${String(USERNAME_MIN)} to ${String(USERNAME_MAX)} characters.`;
  }
  return USERNAME_PATTERN.test(value)
    ? null
    : "Use only letters without accents, digits, and _ . -";
}

export const PASSWORD: AccountField<"password"> = {
  name: "password",
  label: "Password",
  autoComplete: "current-password",
  validate: required("Enter your password."),
};

export const NEW_USERNAME: AccountField<"username"> = {
  name: "username",
  label: "Username",
  description: "Other players see this name.",
  autoComplete: "username",
  validate: checkNewUsername,
};

/** A new password, twice. */
export const NEW_PASSWORD: readonly AccountField<"next" | "repeated">[] = [
  {
    name: "next",
    label: "New password",
    description: `At least ${String(PASSWORD_MIN)} characters.`,
    autoComplete: "new-password",
    validate: checkNewPassword,
  },
  {
    name: "repeated",
    label: "Repeat the password",
    autoComplete: "new-password",
    validate: (value, { next }): string | null =>
      value === next ? null : "The passwords are different.",
  },
];

/** From an authenticator app. */
export const CODE: AccountField<"code"> = {
  name: "code",
  label: "Code from your authenticator app",
  autoComplete: "one-time-code",
  validate: (value): string | null =>
    /^\d{6}$/.test(value.replace(/\s/g, ""))
      ? null
      : "Enter the 6 digits that the app shows.",
};
