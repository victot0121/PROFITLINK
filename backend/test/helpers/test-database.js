const testDatabaseNamePattern = /^profitlink_[a-z0-9_]+_test$/i;

export const testDatabaseUri = (databaseName) => {
  const baseUri = process.env.TEST_MONGODB_URI;
  if (!baseUri) {
    throw new Error(
      "TEST_MONGODB_URI is required; refusing to use MONGODB_URI for destructive test suites."
    );
  }
  if (!testDatabaseNamePattern.test(databaseName)) {
    throw new Error("Database-backed tests must use an isolated ProfitLink test database.");
  }
  if (
    process.env.MONGODB_URI &&
    baseUri.trim() === process.env.MONGODB_URI.trim()
  ) {
    throw new Error("TEST_MONGODB_URI must not equal MONGODB_URI.");
  }

  const queryIndex = baseUri.indexOf("?");
  const uriAuthorityAndPath =
    queryIndex < 0 ? baseUri : baseUri.slice(0, queryIndex);
  const query = queryIndex < 0 ? "" : baseUri.slice(queryIndex);
  const match = uriAuthorityAndPath.match(
    /^(mongodb(?:\+srv)?:\/\/[^/]+)(?:\/[^/?]*)?$/i
  );
  if (!match) {
    throw new Error("TEST_MONGODB_URI must be a valid MongoDB connection URI.");
  }
  const baseDatabaseMatch = uriAuthorityAndPath.match(
    /^mongodb(?:\+srv):\/\/[^/]+\/([^/?]+)$/i
  ) || uriAuthorityAndPath.match(
    /^mongodb:\/\/[^/]+\/([^/?]+)$/i
  );
  if (
    baseDatabaseMatch &&
    !testDatabaseNamePattern.test(decodeURIComponent(baseDatabaseMatch[1]))
  ) {
    throw new Error(
      "TEST_MONGODB_URI must not target a development or production database namespace."
    );
  }

  return `${match[1]}/${databaseName}${query}`;
};
