import { describe, expect, it } from "vite-plus/test";

import { dominantLogoColor, logoColorCss } from "./logoColor";

type Rgba = readonly [number, number, number, number];
const pixels = (...runs: ReadonlyArray<readonly [count: number, color: Rgba]>) =>
  new Uint8ClampedArray(
    runs.flatMap(([count, color]) => Array.from({ length: count }, () => color).flat()),
  );

const WHITE: Rgba = [255, 255, 255, 255];
const BLACK: Rgba = [0, 0, 0, 255];
const ORANGE: Rgba = [255, 149, 0, 255];
const BLUE: Rgba = [20, 90, 240, 255];

describe("dominantLogoColor", () => {
  it.each([
    ["a colour under a larger white area", pixels([60, WHITE], [40, ORANGE]), 35],
    ["the larger of two colours", pixels([70, BLUE], [30, ORANGE]), 221],
    [
      "reds on both sides of hue 0",
      pixels([30, [240, 20, 40, 255]], [30, [240, 40, 20, 255]], [40, BLUE]),
      0,
    ],
    ["a dark colour", pixels([100, [0, 70, 70, 255]]), 180],
  ])("finds %s", (_name, data, hue) => {
    expect(dominantLogoColor(data)?.hue).toBeCloseTo(hue, -0.5);
  });

  it.each([
    ["black and white", pixels([50, WHITE], [50, BLACK])],
    ["transparent pixels", pixels([100, [255, 0, 0, 0]])],
    ["a speck of colour", pixels([99, WHITE], [1, ORANGE])],
  ])("finds none in %s", (_name, data) => {
    expect(dominantLogoColor(data)).toBeNull();
  });

  it("keeps the bar readable on light and dark sidebars", () => {
    expect(dominantLogoColor(pixels([10, [0, 40, 40, 255]]))?.lightness).toBe(45);
    expect(dominantLogoColor(pixels([10, [190, 215, 255, 255]]))?.lightness).toBe(60);
  });
});

describe("logoColorCss", () => {
  it("is gray for a logo without colour", () => {
    expect(logoColorCss(dominantLogoColor(pixels([50, WHITE], [50, BLACK])))).toBe(
      "var(--color-gray-500)",
    );
    expect(logoColorCss(dominantLogoColor(pixels([10, ORANGE])))).toBe("hsl(35 95% 50%)");
  });
});
