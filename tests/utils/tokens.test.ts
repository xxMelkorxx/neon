import { describe, expect, it } from 'vitest';

import { estimatePromptTokens, formatBytes } from '../../src/utils/tokens';

describe('tokens utils', () => {
  it('estimates prompt tokens including image attachments', () => {
    expect(estimatePromptTokens('', 0)).toBe(0);
    expect(estimatePromptTokens('hello world', 0)).toBe(4);
    expect(estimatePromptTokens('hi', 2)).toBe(1 + 512);
  });

  it('formats byte counts cleanly', () => {
    expect(formatBytes(0)).toBe('0 MB');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
