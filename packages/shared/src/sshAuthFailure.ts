export function isSshAuthFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const normalized = message.toLowerCase();
  return (
    /permission denied \((?:publickey|password|keyboard-interactive|hostbased|gssapi-keyex|gssapi-with-mic)[^)]*\)/u.test(
      normalized,
    ) ||
    /\bauthentication failed\b/u.test(normalized) ||
    /too many authentication failures/u.test(normalized)
  );
}
