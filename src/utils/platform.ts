import type { Terminal } from '@xterm/xterm';

/** True when running inside macOS / iOS WebKit. */
export const IS_MAC: boolean =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.userAgent);

/** True when running on Windows. */
export const IS_WINDOWS: boolean =
  typeof navigator !== 'undefined' && /Win/i.test(navigator.userAgent);

/** Primary modifier key label for user-facing hints (`Cmd` on macOS, `Ctrl` elsewhere). */
export const MOD_KEY_LABEL: string = IS_MAC ? 'Cmd' : 'Ctrl';

/** Alternate modifier key label (`⌥` on macOS, `Alt` elsewhere). */
export const ALT_KEY_LABEL: string = IS_MAC ? '⌥' : 'Alt';

/** Host file manager reveal action label. */
export const REVEAL_IN_FM_LABEL: string = IS_MAC ? 'Reveal in Finder' : 'Show in Explorer';

/** Default interactive shell display label for the quick terminal drawer. */
export const DEFAULT_SHELL_LABEL: string = IS_WINDOWS ? 'PowerShell' : 'zsh';

/**
 * Handles cross-platform terminal clipboard keyboard shortcuts (`Ctrl+Shift+C/V`, `Ctrl+V`,
 * and selection-aware `Ctrl+C` on Windows/Linux).
 *
 * @param ev - Raw keyboard event passed by `xterm.js` custom key handler.
 * @param term - Active `Terminal` instance.
 * @param onPaste - Callback invoked with clipboard text to write to the PTY.
 * @param onCopied - Optional callback invoked with copied character count.
 * @returns `false` when the shortcut was handled and must not be forwarded to the PTY, or `null` otherwise.
 */
export function handleTerminalClipboardKey(
  ev: KeyboardEvent,
  term: Terminal,
  onPaste: (text: string) => void,
  onCopied?: (charCount: number) => void,
): false | null {
  if (IS_MAC || !ev.ctrlKey || ev.metaKey || ev.altKey) {
    return null;
  }

  const key = ev.key.toLowerCase();

  // Ctrl+Shift+C: always copy selection.
  if (key === 'c' && ev.shiftKey) {
    if (ev.type === 'keydown') {
      const text = term.getSelection();
      if (text.length > 0 && navigator.clipboard) {
        void navigator.clipboard.writeText(text).then(() => onCopied?.(text.length));
      }
    }
    return false;
  }

  // Ctrl+C without Shift: copy when text is selected, otherwise forward SIGINT to PTY.
  if (key === 'c' && !ev.shiftKey) {
    if (term.hasSelection()) {
      if (ev.type === 'keydown') {
        const text = term.getSelection();
        if (text.length > 0 && navigator.clipboard) {
          void navigator.clipboard.writeText(text).then(() => onCopied?.(text.length));
        }
        term.clearSelection();
      }
      return false;
    }
    return null;
  }

  // Ctrl+V or Ctrl+Shift+V: paste text from clipboard into PTY.
  if (key === 'v') {
    if (ev.type === 'keydown' && navigator.clipboard) {
      void navigator.clipboard.readText().then((text) => {
        if (text) onPaste(text);
      });
    }
    return false;
  }

  return null;
}
