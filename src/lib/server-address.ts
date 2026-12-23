export const DEFAULT_HOST: string = "archipelago.gg";
export const DEFAULT_PORT: string = "38281";

export type ConnectionDetails = {
  host: string;
  port: string;
  slot: string;
  password: string;
};

export type ServerAddress = { host: string; port?: string };

export type FieldErrors = Partial<Record<keyof ConnectionDetails, string>>;

/** An error whose message can be shown as is, optionally tied to one form field. */
export class ConnectError extends Error {
  constructor(
    message: string,
    readonly field?: keyof ConnectionDetails,
  ) {
    super(message);
  }
}

/** Splits an address such as "archipelago.gg:12345", so a pasted one fills both fields. */
export function splitAddress(value: string): ServerAddress {
  const match: RegExpMatchArray | null = value
    .trim()
    .match(/^((?:wss?:\/\/)?(?:\[[^\]]+\]|[^:/\s]+)):(\d+)\/?$/i);
  const [, host, port]: (string | undefined)[] = match ?? [];
  return host && port ? { host, port } : { host: value };
}

export function buildAddress(host: string, port: string): string | null {
  const address: string = `${host.trim()}:${port.trim()}`;
  const hasScheme: boolean = /^wss?:\/\//i.test(address);
  try {
    const url: URL = new URL(hasScheme ? address : `wss://${address}`);
    const isPlainHost: boolean =
      url.pathname === "/" && !url.search && !url.hash && !url.username;
    return isPlainHost ? address : null;
  } catch {
    return null;
  }
}

export function validate(details: ConnectionDetails): FieldErrors {
  const errors: FieldErrors = {};
  const port: number = Number(details.port);

  if (!/^\d+$/.test(details.port.trim()) || port < 1 || port > 65535) {
    errors.port = "Enter a port between 1 and 65535.";
  }
  if (!details.host.trim()) {
    errors.host = "Enter a server address.";
  } else if (!buildAddress(details.host, DEFAULT_PORT)) {
    errors.host = "Enter a server name only, such as archipelago.gg.";
  }
  if (!details.slot.trim()) {
    errors.slot = "Enter your slot name.";
  }
  return errors;
}
