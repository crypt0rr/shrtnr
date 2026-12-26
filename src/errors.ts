/** Logs an error so that `wrangler tail --search shrtnr-error` finds it. */
export function logError(error: unknown): void {
  console.error("shrtnr-error", describeError(error));
}

/** What may be logged about an error. It must never contain a slug, a destination or visitor data. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return "unknown";
  // D1's own messages name tables and limits. Any other message could quote what somebody sent.
  if (error.message.startsWith("D1_ERROR")) return error.message;
  return `${error.name} ${error.stack?.match(/^\s+at .*$/m)?.[0].trim() ?? ""}`.trim();
}
