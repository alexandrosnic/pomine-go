import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1, // specs share one database and resetDb() clears it
  use: { ...devices["Pixel 7"], baseURL: "http://localhost:3000" },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: false,
    timeout: 180_000,
    env: { GENERATION_PROVIDER: "fake" },
  },
});
