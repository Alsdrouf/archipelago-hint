import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";

import { ApiError, callApi } from "@/lib/api";

/** Only in the browser. */
export const canUsePasskeys = (): boolean => browserSupportsWebAuthn();

/** Browsers give these for reasons that they don't tell, for privacy. */
const PROBLEMS: Readonly<Record<string, string>> = {
  NotAllowedError: "It was cancelled, took too long, or no passkey was found.",
  AbortError: "It was cancelled.",
  InvalidStateError: "This device already has a passkey for this account.",
  SecurityError: "Passkeys only work at the usual address of this website.",
};

async function ask<T>(question: () => Promise<T>): Promise<T> {
  try {
    return await question();
  } catch (error: unknown) {
    const name: string = error instanceof Error ? error.name : "";
    throw new ApiError(
      PROBLEMS[name] ?? "Your browser couldn't use a passkey.",
      null,
    );
  }
}

export async function signInWithPasskey(): Promise<void> {
  const optionsJSON = (await callApi(
    "GET",
    "/auth/passkey/generate-authenticate-options",
  )) as PublicKeyCredentialRequestOptionsJSON;
  const response = await ask(() => startAuthentication({ optionsJSON }));
  await callApi("POST", "/auth/passkey/verify-authentication", {
    body: { response },
  });
}

export async function addPasskey(
  name: string,
  username: string,
): Promise<void> {
  const options = (await callApi(
    "GET",
    "/auth/passkey/generate-register-options",
  )) as PublicKeyCredentialCreationOptionsJSON;
  const response = await ask(() =>
    startRegistration({
      optionsJSON: {
        ...options,
        // What the device shows when choosing between passkeys.
        user: { ...options.user, name: username, displayName: username },
      },
    }),
  );
  await callApi("POST", "/auth/passkey/verify-registration", {
    body: { response, name },
  });
}
