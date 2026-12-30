import test from "node:test";
import assert from "node:assert/strict";
import { testDatabaseUri } from "./helpers/test-database.js";

test("test database helper requires TEST_MONGODB_URI", () => {
  const previousTestUri = process.env.TEST_MONGODB_URI;
  const previousMongoUri = process.env.MONGODB_URI;
  try {
    delete process.env.TEST_MONGODB_URI;
    assert.throws(
      () => testDatabaseUri("profitlink_environment_test"),
      /TEST_MONGODB_URI is required/
    );
  } finally {
    if (previousTestUri === undefined) delete process.env.TEST_MONGODB_URI;
    else process.env.TEST_MONGODB_URI = previousTestUri;
    if (previousMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = previousMongoUri;
  }
});

test("test database helper rejects MONGODB_URI substitution", () => {
  const previousTestUri = process.env.TEST_MONGODB_URI;
  const previousMongoUri = process.env.MONGODB_URI;
  try {
    process.env.MONGODB_URI =
      "mongodb://127.0.0.1:27017/profitlink_development";
    process.env.TEST_MONGODB_URI = process.env.MONGODB_URI;
    assert.throws(
      () => testDatabaseUri("profitlink_environment_test"),
      /must not equal MONGODB_URI/
    );
  } finally {
    if (previousTestUri === undefined) delete process.env.TEST_MONGODB_URI;
    else process.env.TEST_MONGODB_URI = previousTestUri;
    if (previousMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = previousMongoUri;
  }
});

test("test database helper rewrites only to a ProfitLink test database", () => {
  const previousTestUri = process.env.TEST_MONGODB_URI;
  const previousMongoUri = process.env.MONGODB_URI;
  try {
    delete process.env.MONGODB_URI;
    process.env.TEST_MONGODB_URI =
      "mongodb://127.0.0.1:27017/profitlink_isolated_test";
    const uri = testDatabaseUri("profitlink_environment_test");
    assert.match(uri, /\/profitlink_environment_test$/);
  } finally {
    if (previousTestUri === undefined) delete process.env.TEST_MONGODB_URI;
    else process.env.TEST_MONGODB_URI = previousTestUri;
    if (previousMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = previousMongoUri;
  }
});
