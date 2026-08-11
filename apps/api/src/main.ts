import { db } from "@lumen/db";

import { env } from "./env";
import { buildServer } from "./server";

const app = await buildServer();

/** Finish in-flight requests before exiting, instead of dropping them. */
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    app.log.info({ signal }, "shutting down");
    void app
      .close()
      .then(() => db.$disconnect())
      .then(() => process.exit(0));
  });
}

try {
  await app.listen({ port: env.API_PORT, host: "0.0.0.0" });
} catch (error) {
  app.log.error(error, "failed to start server");
  process.exit(1);
}
