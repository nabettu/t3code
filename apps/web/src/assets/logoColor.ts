import { dominantLogoColor, LOGO_SAMPLE_SIZE, logoColorCss } from "@t3tools/shared/logoColor";

/** Rejects when the image cannot load or its host does not let the page read its pixels. */
export async function readLogoColor(src: string): Promise<string> {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = src;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = LOGO_SAMPLE_SIZE;
  canvas.height = LOGO_SAMPLE_SIZE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas is unavailable.");
  context.drawImage(image, 0, 0, LOGO_SAMPLE_SIZE, LOGO_SAMPLE_SIZE);
  const color = dominantLogoColor(
    context.getImageData(0, 0, LOGO_SAMPLE_SIZE, LOGO_SAMPLE_SIZE).data,
  );
  return logoColorCss(color, "var(--color-gray-500)");
}
