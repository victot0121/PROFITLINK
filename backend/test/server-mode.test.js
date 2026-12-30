import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const backendDirectory = fileURLToPath(new URL("..", import.meta.url));
const serverEntry = fileURLToPath(new URL("../src/server.js", import.meta.url));

test("server entrypoint refuses test mode before database connection", () => {
  const result = spawnSync(process.execPath, [serverEntry], {
    cwd: backendDirectory,
    encoding: "utf8",
    timeout: 10000,
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      WINDIR: process.env.WINDIR,
      NODE_ENV: "test",
      MONGODB_URI: "",
      JWT_SECRET: "test-only-startup-guard",
      PAYSTACK_MODE: "test",
      PAYSTACK_API_BASE_URL: "https://api.paystack.co",
    },
  });

  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /server\.js cannot run in test mode/);
  assert.doesNotMatch(`${result.stdout}\n${result.stderr}`, /mongodb(?:\+srv)?:\/\//i);
});
