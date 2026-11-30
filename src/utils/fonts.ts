const CANDIDATE_MONO_FONTS: ReadonlyArray<{ label: string; family: string; builtin?: boolean }> = [
  { label: 'JetBrains Mono (built-in)', family: 'JetBrains Mono', builtin: true },
  { label: 'SF Mono', family: 'SF Mono' },
  { label: 'Menlo', family: 'Menlo' },
  { label: 'Monaco', family: 'Monaco' },
  { label: 'Fira Code', family: 'Fira Code' },
  { label: 'Cascadia Code', family: 'Cascadia Code' },
  { label: 'Hack', family: 'Hack' },
  { label: 'MesloLGS NF', family: 'MesloLGS NF' },
  { label: 'Iosevka', family: 'Iosevka' },
  { label: 'Source Code Pro', family: 'Source Code Pro' },
  { label: 'IBM Plex Mono', family: 'IBM Plex Mono' },
  { label: 'Geist Mono', family: 'Geist Mono' },
  { label: 'Courier New', family: 'Courier New' },
];

const PROBE_SAMPLE = 'mmmmmmmmmmlli10O{}[]()';
const PROBE_SIZE = '72px';

export interface AvailableFontOption {
  label: string;
  value: string;
}

/**
 * Checks whether a font family is available in the current browser/WebView via canvas width probing.
 *
 * @param family - Font family name to probe.
 * @returns `true` if the font renders differently from generic fallback fonts.
 */
function isFontAvailable(family: string): boolean {
  if (typeof document === 'undefined') return false;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const baseFonts = ['monospace', 'sans-serif', 'serif'];
  for (const base of baseFonts) {
    ctx.font = `${PROBE_SIZE} ${base}`;
    const baseWidth = ctx.measureText(PROBE_SAMPLE).width;
    ctx.font = `${PROBE_SIZE} "${family}", ${base}`;
    const testWidth = ctx.measureText(PROBE_SAMPLE).width;
    if (testWidth !== baseWidth) {
      return true;
    }
  }
  return false;
}

/**
 * Returns the list of monospace fonts actually available on this system (always including bundled JetBrains Mono).
 *
 * @returns Array of available font options ready for UI selection.
 */
export function detectAvailableMonoFonts(): AvailableFontOption[] {
  const fallbackStack = '"JetBrains Mono", "SF Mono", Menlo, monospace';
  return CANDIDATE_MONO_FONTS.filter((c) => c.builtin || isFontAvailable(c.family)).map((c) => ({
    label: c.label,
    value: c.builtin ? fallbackStack : `"${c.family}", ${fallbackStack}`,
  }));
}
