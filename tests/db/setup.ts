// Loads .env.local for db tests (Node's built-in loader, no dependency).
try {
  process.loadEnvFile(".env.local");
} catch {
  // env may already be provided by the shell
}
