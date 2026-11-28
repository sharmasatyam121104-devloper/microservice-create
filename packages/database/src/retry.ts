import { defaultSleep, type ConnectRetryOptions } from "./types.js";

export interface RetryRunOptions extends ConnectRetryOptions {
  readonly engine: string;
  readonly sleepBetweenAttempts?: boolean;
}

/**
 * Runs `operation` up to `maxRetries + 1` times with exponential backoff
 * (1s, 2s, 4s, ... capped at 8s), mirroring the retry policy the generated
 * services already use for MongoDB.
 */
export async function connectWithRetry(
  operation: (attempt: number, totalAttempts: number) => Promise<void>,
  options: RetryRunOptions,
): Promise<void> {
  const maxRetries = options.maxRetries ?? 5;
  const totalAttempts = maxRetries + 1;
  const sleep = options.sleep ?? defaultSleep;
  const backoff = options.sleepBetweenAttempts !== false;

  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    try {
      options.logger?.info({ attempt, totalAttempts }, `Connecting to ${options.engine}`);
      await operation(attempt, totalAttempts);
      return;
    } catch (error) {
      options.logger?.warn(
        { err: error, attempt, totalAttempts },
        `${options.engine} connection attempt failed`,
      );

      if (attempt === totalAttempts) {
        throw new Error(`Could not connect to ${options.engine} after ${totalAttempts} attempts.`, {
          cause: error,
        });
      }

      if (backoff) {
        await sleep(Math.min(1000 * 2 ** (attempt - 1), 8000));
      }
    }
  }
}
