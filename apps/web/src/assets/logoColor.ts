export interface LogoColor {
  readonly hue: number;
  readonly saturation: number;
  readonly lightness: number;
}

const HUE_BUCKETS = 24;
const SAMPLE_SIZE = 48;
const MIN_CHROMA = 0.15;
const MIN_COLORED_SHARE = 0.04;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function rgbToHsl(r: number, g: number, b: number): LogoColor {
  const max = Math.max(r, g, b);
  const chroma = max - Math.min(r, g, b);
  const lightness = max - chroma / 2;
  const sector =
    chroma === 0
      ? 0
      : max === r
        ? ((g - b) / chroma + 6) % 6
        : max === g
          ? (b - r) / chroma + 2
          : (r - g) / chroma + 4;
  return {
    hue: sector * 60,
    saturation: chroma === 0 ? 0 : (chroma / (1 - Math.abs(2 * lightness - 1))) * 100,
    lightness: lightness * 100,
  };
}

/**
 * The colour a logo is remembered by: its most common hue, weighted by how vivid each pixel is, at a
 * lightness that shows on light and dark sidebars. Null for a logo without colour.
 */
export function dominantLogoColor(rgba: Uint8ClampedArray): LogoColor | null {
  const buckets = Array.from({ length: HUE_BUCKETS }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  let opaque = 0;
  let colored = 0;
  for (let index = 0; index < rgba.length; index += 4) {
    const alpha = rgba[index + 3]! / 255;
    if (alpha < 0.5) continue;
    opaque++;
    const r = rgba[index]! / 255;
    const g = rgba[index + 1]! / 255;
    const b = rgba[index + 2]! / 255;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (chroma < MIN_CHROMA) continue;
    colored++;
    const weight = chroma * alpha;
    const bucket = buckets[Math.floor((rgbToHsl(r, g, b).hue / 360) * HUE_BUCKETS) % HUE_BUCKETS]!;
    bucket.weight += weight;
    bucket.r += r * weight;
    bucket.g += g * weight;
    bucket.b += b * weight;
  }
  if (opaque === 0 || colored / opaque < MIN_COLORED_SHARE) return null;

  // Each bucket counts with its neighbours, so a hue on a bucket's edge is not split in two.
  let best = { weight: 0, r: 0, g: 0, b: 0 };
  for (let index = 0; index < HUE_BUCKETS; index++) {
    const sum = { weight: 0, r: 0, g: 0, b: 0 };
    for (const offset of [HUE_BUCKETS - 1, 0, 1]) {
      const bucket = buckets[(index + offset) % HUE_BUCKETS]!;
      sum.weight += bucket.weight;
      sum.r += bucket.r;
      sum.g += bucket.g;
      sum.b += bucket.b;
    }
    if (sum.weight > best.weight) best = sum;
  }
  const color = rgbToHsl(best.r / best.weight, best.g / best.weight, best.b / best.weight);
  return {
    hue: Math.round(color.hue),
    saturation: Math.round(clamp(color.saturation, 45, 95)),
    lightness: Math.round(clamp(color.lightness, 45, 60)),
  };
}

/** A logo without colour gets the gray of the palette's own gray bar. */
export function logoColorCss(color: LogoColor | null): string {
  return color
    ? `hsl(${color.hue} ${color.saturation}% ${color.lightness}%)`
    : "var(--color-gray-500)";
}

/** Rejects when the image cannot load or its host does not let the page read its pixels. */
export async function readLogoColor(src: string): Promise<string> {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = src;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = SAMPLE_SIZE;
  canvas.height = SAMPLE_SIZE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas is unavailable.");
  context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
  return logoColorCss(dominantLogoColor(context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data));
}
