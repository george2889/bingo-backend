import pg from "pg";

const schema = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    first_name TEXT NOT NULL,
    username TEXT NOT NULL,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT 'Lafayette, California',
    home_type TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_idx ON users (lower(username));
  CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`;

/**
 * Connects to Postgres. With a DATABASE_URL (e.g. Neon) it uses a pg Pool;
 * without one it falls back to an in-memory PGlite instance for local dev/tests.
 * Both expose `query(text, params) -> { rows }`.
 */
export async function createDatabase(databaseUrl) {
  let client;
  if (databaseUrl) {
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 5 });
    client = {
      query: (text, params) => pool.query(text, params),
      exec: (text) => pool.query(text),
      close: () => pool.end(),
    };
  } else {
    if (process.env.NODE_ENV === "production") {
      throw new Error("DATABASE_URL is required in production");
    }
    const { PGlite } = await import("@electric-sql/pglite");
    const lite = new PGlite();
    client = {
      query: (text, params) => lite.query(text, params),
      exec: (text) => lite.exec(text),
      close: () => lite.close(),
    };
  }

  await client.exec(schema);
  return {
    query: client.query,
    async one(text, params) {
      return (await client.query(text, params)).rows[0];
    },
    close: client.close,
  };
}

export function isUniqueViolation(error) {
  return error?.code === "23505";
}
