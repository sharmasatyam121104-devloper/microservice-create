import type { AskQuestion } from "../project/wizard.js";

export const authDatabases = ["mongodb", "prisma"] as const;

export type AuthDatabase = (typeof authDatabases)[number];
export type AuthDatabaseVariant = AuthDatabase | "none";

const authDatabaseAliases: Readonly<Record<string, AuthDatabase>> = {
  "1": "mongodb",
  mongo: "mongodb",
  mongodb: "mongodb",
  mongoose: "mongodb",
  "2": "prisma",
  postgres: "prisma",
  postgresql: "prisma",
  prisma: "prisma",
};

export function parseAuthDatabase(value: string): AuthDatabase {
  const database = authDatabaseAliases[value.trim().toLowerCase()];

  if (!database) {
    throw new Error(
      `Unknown auth database "${value}". Choose one of: ${authDatabases.join(", ")}.`,
    );
  }

  return database;
}

function authDatabaseQuestion(error?: string): string {
  const lines = [
    "Auth ke liye kaun sa database chahiye?",
    "1. MongoDB (Mongoose)",
    "2. PostgreSQL (Prisma)",
  ];

  if (error) {
    lines.push(error);
  }

  lines.push("Choose 1 or 2 [1]: ");
  return lines.join("\n");
}

export async function promptAuthDatabase(ask: AskQuestion): Promise<AuthDatabase> {
  let question = authDatabaseQuestion();

  while (true) {
    const answer = (await ask(question)).trim();

    if (answer === "") {
      return "mongodb";
    }

    try {
      return parseAuthDatabase(answer);
    } catch {
      question = authDatabaseQuestion('Please enter "1" for MongoDB or "2" for PostgreSQL.');
    }
  }
}
