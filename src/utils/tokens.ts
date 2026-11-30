const CHARS_PER_TOKEN = 3;
const TOKENS_PER_IMAGE = 256;
const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * 1024;

/**
 * Estimates approximate token count for prompt text and image attachments.
 *
 * @param text - Prompt text body.
 * @param attachmentCount - Number of attached images.
 * @returns Approximate token count.
 */
export function estimatePromptTokens(text: string, attachmentCount: number): number {
  const trimmed = text.trim();
  const textTokens = trimmed.length === 0 ? 0 : Math.ceil(trimmed.length / CHARS_PER_TOKEN);
  return textTokens + Math.max(0, attachmentCount) * TOKENS_PER_IMAGE;
}

/**
 * Formats a byte count into a compact human-readable unit string.
 *
 * @param bytes - Non-negative size in bytes.
 * @returns Formatted size such as `"12 MB"` or `"420 KB"`.
 */
export function formatBytes(bytes: number): string {
  if (bytes <= 0) {
    return '0 MB';
  }
  if (bytes >= BYTES_PER_MB) {
    return `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / BYTES_PER_KB))} KB`;
}
