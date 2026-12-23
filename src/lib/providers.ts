import type { ProviderResponse, SignInProvider } from "@api/contract";

import { callApi } from "@/lib/api";

export const PROVIDER_NAMES: Record<SignInProvider, string> = {
  google: "Google",
  discord: "Discord",
};

/** Leaves for the other website, which sends people back to this page. */
export async function signInWith(provider: SignInProvider): Promise<void> {
  const { pathname, search } = window.location;
  await leaveFor("/auth/sign-in/social", {
    provider,
    page: pathname + search,
  });
}

/** Lets someone who is signed in also use this account to sign in. */
export async function connectProvider(provider: SignInProvider): Promise<void> {
  await leaveFor("/auth/link-social", { provider });
}

async function leaveFor(path: string, body: object): Promise<void> {
  const { url } = (await callApi("POST", path, { body })) as ProviderResponse;
  window.location.assign(url);
}

const OTHER_PROBLEM = "That didn't work. Try again.";
const PROBLEMS: Readonly<Record<string, string>> = {
  access_denied: "You cancelled it, so nothing changed.",
  account_already_linked_to_different_user:
    "Another account of this website already uses it.",
  BANNED_USER: "An admin has blocked this account.",
  state_mismatch: "That took too long, or was started in another browser.",
  invalid_code: OTHER_PROBLEM,
};

/** What went wrong at the other website, or on the way back. */
export function describeProviderProblem(code: string): string {
  return PROBLEMS[code] ?? OTHER_PROBLEM;
}
