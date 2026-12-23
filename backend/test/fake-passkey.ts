import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";

import { isoCBOR } from "@simplewebauthn/server/helpers";

const sha256 = (data: string | Uint8Array): Buffer =>
  createHash("sha256").update(data).digest();

type Options = { challenge: string };

const PRESENT = 0x01;
const VERIFIED = 0x04;
const HAS_KEY = 0x40;

/** What a phone or a password manager does for a passkey. */
export class FakePasskey {
  private readonly id: Buffer = randomBytes(32);
  private readonly privateKey: KeyObject;
  private readonly publicKey: KeyObject;
  /** Whether it asked for a fingerprint, a face or a PIN. */
  isVerified = true;

  constructor(private readonly origin: string) {
    ({ privateKey: this.privateKey, publicKey: this.publicKey } =
      generateKeyPairSync("ec", { namedCurve: "P-256" }));
  }

  private clientData(type: string, challenge: string): Buffer {
    return Buffer.from(
      JSON.stringify({ type, challenge, origin: this.origin }),
    );
  }

  private authData(flags: number, rest: Uint8Array = Buffer.of()): Buffer {
    return Buffer.concat([
      sha256(new URL(this.origin).hostname),
      Buffer.of(PRESENT | flags | (this.isVerified ? VERIFIED : 0)),
      Buffer.alloc(4),
      rest,
    ]);
  }

  private answer(response: object): object {
    const id: string = this.id.toString("base64url");
    return {
      id,
      rawId: id,
      type: "public-key",
      clientExtensionResults: {},
      response,
    };
  }

  register({ challenge }: Options): object {
    const { x = "", y = "" } = this.publicKey.export({ format: "jwk" });
    const key: Uint8Array = isoCBOR.encode(
      new Map<number, number | Uint8Array>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, new Uint8Array(Buffer.from(x, "base64url"))],
        [-3, new Uint8Array(Buffer.from(y, "base64url"))],
      ]),
    );
    const authData: Buffer = this.authData(
      HAS_KEY,
      Buffer.concat([Buffer.alloc(16), Buffer.of(0, 32), this.id, key]),
    );
    const attestation: Uint8Array = isoCBOR.encode(
      new Map<string, string | Uint8Array | Map<string, string>>([
        ["fmt", "none"],
        ["attStmt", new Map<string, string>()],
        ["authData", new Uint8Array(authData)],
      ]),
    );
    return this.answer({
      clientDataJSON: this.clientData("webauthn.create", challenge).toString(
        "base64url",
      ),
      attestationObject: Buffer.from(attestation).toString("base64url"),
      transports: ["internal"],
    });
  }

  signIn({ challenge }: Options): object {
    const clientData: Buffer = this.clientData("webauthn.get", challenge);
    const authData: Buffer = this.authData(0);
    return this.answer({
      clientDataJSON: clientData.toString("base64url"),
      authenticatorData: authData.toString("base64url"),
      signature: sign(
        "sha256",
        Buffer.concat([authData, sha256(clientData)]),
        this.privateKey,
      ).toString("base64url"),
    });
  }
}
