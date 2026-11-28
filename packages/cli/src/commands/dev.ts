import { findWorkspaceRoot } from "@microservice-scapfold/config";
import type { Command } from "../command.js";
import { startServices, startStack, stopStartedServices } from "../lib/process/manager.js";

function runStack(
  root: string,
  env: NodeJS.ProcessEnv,
  io: { out(t?: string): void; err(t?: string): void },
): Promise<number> {
  const { child } = startStack(root, env);

  return new Promise<number>((resolve) => {
    child.once("error", (error) => {
      io.err(`Could not start the development stack: ${error.message}`);
      resolve(1);
    });

    child.once("close", (code) => {
      resolve(code ?? 1);
    });
  });
}

export const devCommand: Command = {
  name: "dev",
  summary: "Run the development stack or selected services",
  usage: "dev [service...]",
  description:
    "Without arguments, runs the full development stack in the foreground through the " +
    "existing dev:all script (builds shared packages, checks ports, and tracks state). " +
    "With service names, starts only those registered services with prefixed output; " +
    "Ctrl+C stops them gracefully.",
  positionals: [
    {
      name: "service",
      description: "Optional service names, for example gateway, auth, or user-service",
      required: false,
      variadic: true,
    },
  ],
  options: [],
  examples: [
    "microservice-create dev",
    "microservice-create dev auth user",
    "microservice-create dev notification-service",
  ],
  async run(invocation, context) {
    const root = findWorkspaceRoot(context.cwd);

    if (invocation.positionals.length === 0) {
      return await runStack(root, context.env, context.io);
    }

    const started = startServices({
      root,
      serviceNames: invocation.positionals,
      onOutput: (name, line) => {
        context.io.out(`[${name}] ${line}`);
      },
    });

    context.io.out(`Started ${String(started.length)} service(s). Press Ctrl+C to stop.`);

    return await new Promise<number>((resolve) => {
      let shuttingDown = false;

      const shutdown = async () => {
        if (shuttingDown) {
          return;
        }

        shuttingDown = true;
        context.io.out("");
        context.io.out("Stopping services...");

        const result = await stopStartedServices(started);
        context.io.out(
          `Stopped ${String(result.stopped.length)} service(s).` +
            (result.failed.length > 0 ? ` Failed to stop: ${result.failed.join(", ")}.` : ""),
        );
        resolve(result.failed.length > 0 ? 1 : 0);
      };

      const onSignal = () => {
        void shutdown();
      };

      process.on("SIGINT", onSignal);
      process.on("SIGTERM", onSignal);

      for (const entry of started) {
        entry.child.once("exit", (code) => {
          if (!shuttingDown) {
            context.io.out(`[${entry.name}] exited with code ${String(code ?? "null")}.`);
            void shutdown();
          }
        });
      }
    });
  },
};
