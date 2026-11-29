import type { AskQuestion } from "../project/wizard.js";

export const databaseProviders = ["mongodb", "prisma"] as const;

export type DatabaseProvider = (typeof databaseProviders)[number];
export type DatabaseVariant = DatabaseProvider;

const databaseAliases: Readonly<Record<string, DatabaseProvider>> = {
  "1": "mongodb",
  mongo: "mongodb",
  mongodb: "mongodb",
  mongoose: "mongodb",
  "2": "prisma",
  postgres: "prisma",
  postgresql: "prisma",
  prisma: "prisma",
};

export function parseDatabase(value: string): DatabaseProvider {
  const database = databaseAliases[value.trim().toLowerCase()];

  if (!database) {
    throw new Error(`Unknown database "${value}". Choose one of: ${databaseProviders.join(", ")}.`);
  }

  return database;
}

function databaseQuestion(error?: string): string {
  const lines = ["Which database do you want?", "1. MongoDB (Mongoose)", "2. PostgreSQL (Prisma)"];

  if (error) {
    lines.push(error);
  }

  lines.push("Choose 1 or 2: ");
  return lines.join("\n");
}

export async function promptDatabase(ask: AskQuestion): Promise<DatabaseProvider> {
  let question = databaseQuestion();
  const error = 'Please enter "1" for MongoDB or "2" for PostgreSQL.';

  while (true) {
    const answer = (await ask(question)).trim();

    if (answer === "") {
      question = databaseQuestion(error);
      continue;
    }

    try {
      return parseDatabase(answer);
    } catch {
      question = databaseQuestion(error);
    }
  }
}

export const authDatabases = databaseProviders;
export type AuthDatabase = DatabaseProvider;
export type AuthDatabaseVariant = DatabaseVariant;

export function parseAuthDatabase(value: string): DatabaseProvider {
  return parseDatabase(value);
}

export async function promptAuthDatabase(ask: AskQuestion): Promise<DatabaseProvider> {
  return promptDatabase(ask);
}
