import { z } from "zod";

/**
 * Environment variables are validated once, at startup.
 *
 * The alternative — reading process.env deep inside the code — means a missing variable
 * surfaces as a confusing runtime failure minutes later. Here the server refuses to boot
 * and prints exactly which variable is wrong.
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  WEB_ORIGIN: z.string().default("http://localhost:3000"),

  /**
   * Signs session tokens. Verified by both this server and the Next.js middleware, so the
   * two must share the value. Short secrets are rejected here rather than quietly
   * weakening every token the system issues.
   */
  JWT_SECRET: z.string().min(16, {
    error: "JWT_SECRET must be at least 16 characters. Generate one: openssl rand -base64 32",
  }),
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
  console.error(`Invalid environment configuration:\n${issues}`);
  process.exit(1);
}

export const env = parsed.data;
