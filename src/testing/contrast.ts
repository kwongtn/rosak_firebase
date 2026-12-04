/**
 * WCAG contrast from the theme's own colour tokens, for specs that keep `src/styles.css` honest.
 * jsdom has no layout or colour engine, so the tokens are read as text and converted here.
 *
 * shortcut: out-of-gamut oklch colours are clipped per channel, where a browser reduces chroma
 * instead; the two differ by a few hundredths of a ratio for the saturated reds. Re-measure in a real
 * browser (computed colours on a canvas) before trusting a pass that is within 0.1 of its limit.
 */

/** An sRGB colour, channels 0 to 1, gamma-encoded, with alpha. */
export interface Rgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

const OKLCH = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)(%?))?\s*\)$/;
const HEX = /^#([0-9a-f]{6})$/i;

/** Parses the two colour forms `styles.css` uses: `oklch(L C H [/ A])` and `#rrggbb`. */
export function parseColor(value: string): Rgba {
  const text = value.trim();
  const hex = HEX.exec(text);
  if (hex) {
    const [r, g, b] = [0, 2, 4].map((at) => parseInt(hex[1].slice(at, at + 2), 16) / 255);
    return { r, g, b, a: 1 };
  }
  const m = OKLCH.exec(text);
  if (!m) {
    throw new Error(`Unsupported colour: ${value}`);
  }
  const lightness = Number(m[1]) / (m[2] ? 100 : 1);
  const alpha = m[5] === undefined ? 1 : Number(m[5]) / (m[6] ? 100 : 1);
  const [r, g, b] = oklchToSrgb(lightness, Number(m[3]), Number(m[4]));
  return { r, g, b, a: alpha };
}

/** OKLCH to gamma-encoded sRGB (Björn Ottosson's OKLab matrices). */
function oklchToSrgb(lightness: number, chroma: number, hueDegrees: number): number[] {
  const hue = (hueDegrees * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((linear) => {
    const c = Math.min(1, Math.max(0, linear));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  });
}

/** `top` at `alpha` (times its own alpha) painted over an opaque `bottom`, as a browser blends. */
export function over(top: Rgba, bottom: Rgba, alpha = 1): Rgba {
  const k = top.a * alpha;
  const mix = (t: number, u: number) => k * t + (1 - k) * u;
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a: 1 };
}

function luminance({ r, g, b }: Rgba): number {
  const [lr, lg, lb] = [r, g, b].map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

/** The WCAG 2 contrast ratio of two opaque colours, 1 to 21. */
export function contrastRatio(first: Rgba, second: Rgba): number {
  const [hi, lo] = [luminance(first), luminance(second)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The custom properties of `:root` (light) and `:root.dark` (dark, over light) in a stylesheet's
 * text, comments stripped. Only plain declarations; a `var()` value is returned as written.
 */
export function themeTokens(css: string): {
  light: Record<string, string>;
  dark: Record<string, string>;
} {
  const block = (selector: string): Record<string, string> => {
    const start = css.indexOf(`${selector} {`);
    if (start < 0) {
      throw new Error(`No ${selector} block`);
    }
    const body = css.slice(start, css.indexOf("\n}", start)).replace(/\/\*[\s\S]*?\*\//g, "");
    return Object.fromEntries(
      [...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]),
    );
  };
  const light = block(":root");
  return { light, dark: { ...light, ...block(":root.dark") } };
}
