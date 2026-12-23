import { dominantLogoColor, LOGO_SAMPLE_SIZE, logoColorCss } from "@t3tools/shared/logoColor";
import type { ImageRef } from "expo-image";

interface NativeLogoPixels {
  /** RGBA bytes of the image scaled to a square. iOS only. */
  readImagePixels(image: ImageRef, size: number): Promise<Uint8Array>;
}

/** Rejects when the image cannot load or the native build cannot read its pixels. */
export async function readLogoColor(src: string): Promise<string> {
  const [{ Image }, { requireNativeModule }] = await Promise.all([
    import("expo-image"),
    import("expo"),
  ]);
  const native = requireNativeModule<NativeLogoPixels>("T3NativeControls");
  const image = await Image.loadAsync(src, {
    maxWidth: LOGO_SAMPLE_SIZE,
    maxHeight: LOGO_SAMPLE_SIZE,
  });
  try {
    const pixels = await native.readImagePixels(image, LOGO_SAMPLE_SIZE);
    return logoColorCss(dominantLogoColor(new Uint8ClampedArray(pixels)), "#6b7280");
  } finally {
    image.release();
  }
}
