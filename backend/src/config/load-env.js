import { existsSync } from "node:fs";
import dns from "node:dns";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

const rootEnvPath = fileURLToPath(new URL("../../.env", import.meta.url));
const legacyEnvPath = fileURLToPath(new URL("../.env", import.meta.url));
const envPath = existsSync(rootEnvPath) ? rootEnvPath : legacyEnvPath;

if (existsSync(envPath)) {
  dotenv.config({ path: envPath });
}

const dnsServers = process.env.DNS_SERVERS?.split(",")
  .map((server) => server.trim())
  .filter(Boolean);

if (dnsServers?.length) {
  dns.setServers(dnsServers);
}
