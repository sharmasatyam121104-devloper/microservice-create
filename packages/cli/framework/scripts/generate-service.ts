function printHelp(): void {
  console.log(`Usage: npm run generate:service -- <name> --db mongodb|prisma [options]

Creates a service, registers it in service-registry.json, the API Gateway,
Docker Compose, the npm workspace scripts, and local environment examples.
Redis is compulsory for every generated service.

Options:
  --db mongodb|prisma       Database provider (required)
  --port <number>           Use a specific port from the configured range
  --no-dev-expose           Do not publish the service port in docker-compose.dev.yml
  --database-url <url>      PostgreSQL connection URL to write into .env (skips prompt)
  --mongodb-uri <url>       MongoDB connection URL to write into .env (skips prompt)
  --redis-url <url>         Redis connection URL to write into .env (skips prompt)
  --skip-env-prompt         Skip URL prompts and reuse existing/default values
  --no-verify               Skip install, typecheck, and tests after generation
  --dry-run                 Validate and print the plan without changing files
  -h, --help                Show this help

Examples:
  npm run generate:service -- orders --db prisma
  npm run generate:service -- products --db mongodb --port 4005`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.includes("-h") || args.includes("--help")) {
    printHelp();
    return;
  }

  try {
    const { run } = await import("../packages/cli/src/index.js");
    const exitCode = await run({ argv: ["generate", ...args] });

    if (exitCode !== 0) {
      process.exitCode = exitCode;
    }
  } catch (error) {
    console.error(`\nGeneration failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

await main();
