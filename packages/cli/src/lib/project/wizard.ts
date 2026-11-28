import readline from "node:readline/promises";
import { isValidProjectName } from "./create.js";

export type AskQuestion = (question: string) => Promise<string>;

export interface WizardAnswers {
  readonly projectName: string;
  readonly install: boolean;
  readonly git: boolean;
}

export interface InteractiveSession {
  readonly ask: AskQuestion;
  close(): void;
}

export function createInteractiveSession(): InteractiveSession {
  const interface_ = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return {
    ask: (question) => interface_.question(question),
    close: () => interface_.close(),
  };
}

async function promptProjectName(ask: AskQuestion, defaultName: string): Promise<string> {
  let prompt = `Project name [${defaultName}]: `;

  while (true) {
    const answer = (await ask(prompt)).trim();
    const value = answer === "" ? defaultName : answer;

    if (isValidProjectName(value)) {
      return value;
    }

    prompt = `Use lowercase letters, numbers, and hyphens only. Project name [${defaultName}]: `;
  }
}

async function promptYesNo(
  ask: AskQuestion,
  question: string,
  defaultAnswer: boolean,
): Promise<boolean> {
  const suffix = defaultAnswer ? "[Y/n]" : "[y/N]";
  const answer = (await ask(`${question} ${suffix}: `)).trim().toLowerCase();

  if (answer === "") {
    return defaultAnswer;
  }

  return answer === "y" || answer === "yes";
}

export async function runWizard(
  ask: AskQuestion,
  defaults: { readonly defaultName?: string },
): Promise<WizardAnswers> {
  const projectName =
    defaults.defaultName === undefined ? "" : await promptProjectName(ask, defaults.defaultName);
  const install = await promptYesNo(ask, "Install dependencies now", true);
  const git = await promptYesNo(ask, "Initialize a git repository", false);

  return { projectName, install, git };
}
