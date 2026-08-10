import { hash } from "@node-rs/argon2";

import { db } from "../src/index";

/**
 * Seeds the two demo accounts the README hands to reviewers.
 *
 * Uses upsert rather than create so the script is safe to run repeatedly: re-seeding a
 * database that already has these users resets their password and role instead of
 * failing on a unique constraint.
 */
const DEMO_USERS = [
  {
    email: "admin@lumen.dev",
    name: "Ada Admin",
    password: "admin1234",
    role: "ADMIN",
  },
  {
    email: "user@lumen.dev",
    name: "Ravi Reader",
    password: "user1234",
    role: "USER",
  },
] as const;

async function main(): Promise<void> {
  for (const user of DEMO_USERS) {
    const passwordHash = await hash(user.password);

    await db.user.upsert({
      where: { email: user.email },
      update: { name: user.name, passwordHash, role: user.role },
      create: {
        email: user.email,
        name: user.name,
        passwordHash,
        role: user.role,
      },
    });

    console.warn(`seeded ${user.role.toLowerCase().padEnd(5)} ${user.email}`);
  }
}

main()
  .catch((error: unknown) => {
    console.error("seed failed:", error);
    process.exitCode = 1;
  })
  .finally(() => {
    void db.$disconnect();
  });
