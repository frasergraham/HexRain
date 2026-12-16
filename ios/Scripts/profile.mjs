// Create (or fetch) the App Store provisioning profile ios/App/ExportOptions.plist
// names, and install it where Xcode looks when signing manually.
//
//     node ios/Scripts/profile.mjs
//
// Needs the same three env vars as release.sh. The profile is tied to the
// account's own distribution certificate, whose private key must be in the
// login keychain. Same arrangement as Hexwalls and Hex Maze.
import { createPrivateKey, sign } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const BUNDLE_ID = "com.hexrain.app";
const NAME = "Hex Rain App Store";
const TYPE = "IOS_APP_STORE";

function env(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const unsigned = [
  b64({ alg: "ES256", kid: env("APP_STORE_API_KEY"), typ: "JWT" }),
  b64({ iss: env("APP_STORE_API_ISSUER"), iat: now, exp: now + 600, aud: "appstoreconnect-v1" }),
].join(".");
const key = createPrivateKey(readFileSync(env("APPLE_API_KEY")));
// Apple wants the raw r||s signature; node emits DER by default.
const sig = sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" });
const token = `${unsigned}.${sig.toString("base64url")}`;

async function asc(method, path, body) {
  const res = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(json.errors)}`);
  return json.data;
}

const profiles = await asc("GET", "/v1/profiles?limit=200");
let profile = profiles.find((p) => p.attributes.name === NAME && p.attributes.profileType === TYPE);
if (profile && profile.attributes.profileState !== "ACTIVE") {
  throw new Error(`"${NAME}" is ${profile.attributes.profileState}: delete it in the developer portal, then rerun`);
}
if (profile) {
  console.log(`found "${NAME}" (${profile.id})`);
} else {
  const cert = (await asc("GET", "/v1/certificates?limit=200")).find(
    (c) => c.attributes.certificateType === "DISTRIBUTION",
  );
  if (!cert) throw new Error("No distribution certificate on the account");
  const bundle = (await asc("GET", "/v1/bundleIds?limit=200")).find(
    (b) => b.attributes.identifier === BUNDLE_ID,
  );
  if (!bundle) throw new Error(`No bundle id ${BUNDLE_ID}`);
  profile = await asc("POST", "/v1/profiles", {
    data: {
      type: "profiles",
      attributes: { name: NAME, profileType: TYPE },
      relationships: {
        bundleId: { data: { type: "bundleIds", id: bundle.id } },
        certificates: { data: [{ type: "certificates", id: cert.id }] },
      },
    },
  });
  console.log(`created "${NAME}" (${profile.id})`);
}

const dir = join(homedir(), "Library/MobileDevice/Provisioning Profiles");
mkdirSync(dir, { recursive: true });
const out = join(dir, "HexRain_App_Store.mobileprovision");
writeFileSync(out, Buffer.from(profile.attributes.profileContent, "base64"));
console.log(`installed ${out}, expires ${profile.attributes.expirationDate}`);
