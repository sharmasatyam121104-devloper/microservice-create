import type { Colorizer } from "../console/colors.js";
import type { GenerationPlan } from "./plan.js";

export function formatPrismaChecklist(plan: GenerationPlan, colors: Colorizer): string[] {
  const database = plan.details.databaseName;
  const schema = `${plan.details.directory}/prisma/schema.prisma`;
  const exampleUrl = `DATABASE_URL="postgresql://postgres:1234@localhost:5433/${database}?schema=public"`;

  return [
    "",
    colors.green(`✅ ${plan.details.name} generated with Prisma`),
    "",
    colors.yellow("📦 Prisma Setup - Do these steps:"),
    "",
    "1. Check if Postgres is running:",
    `   ${colors.cyan("docker ps")}`,
    "",
    "2. Check Postgres PORT:",
    colors.yellow("   If docker shows 0.0.0.0:5433->5432, then use 5433 in .env, not 5432."),
    colors.yellow("   If it shows 0.0.0.0:5432->5432, then use 5432."),
    "",
    "3. Check Postgres PASSWORD:",
    `   ${colors.cyan("docker inspect my-postgres | Select-String POSTGRES_PASSWORD")}`,
    `   ${colors.yellow("Put the SAME password in .env DATABASE_URL.")}`,
    colors.yellow("   Example: If password is 1234, then:"),
    `   ${colors.cyan(exampleUrl)}`,
    "",
    "4. Create the database if it does not exist:",
    `   ${colors.cyan(`CREATE DATABASE ${database};`)}`,
    `   ${colors.yellow("Run it with Docker Postgres:")}`,
    `   ${colors.cyan(
      `docker exec -it my-postgres psql -U postgres -c "CREATE DATABASE ${database};"`,
    )}`,
    "",
    "5. Apply the first migration (Compose does this automatically):",
    `   ${colors.cyan(`npx prisma migrate deploy --schema=${schema}`)}`,
    colors.yellow(
      "   If prisma/migrations is empty, create it first with: " +
        `npx prisma migrate dev --name init --schema=${schema}`,
    ),
    colors.yellow("   Without a migration the service logs a warning and tables are not created."),
    `   ${colors.cyan(`npx prisma db push --schema=${schema}`)} (quick local prototype only)`,
    "",
    "6. Generate Prisma Client:",
    `   ${colors.cyan(`npx prisma generate --schema=${schema}`)}`,
    "",
    colors.yellow("If you skip step 4 and 5, you will get:"),
    colors.yellow(`- "Database ${database} does not exist"`),
    colors.yellow('- "The table public.User does not exist"'),
  ];
}
