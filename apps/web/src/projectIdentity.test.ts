import { describe, expect, it } from "vite-plus/test";

import { deriveProjectIdentity, projectAccentColor } from "./projectIdentity";

describe("projectAccentColor", () => {
  it.each([
    [{ kind: "monogram", text: "T3", color: "rose" }, "rose"],
    [{ kind: "lucide", name: "rocket", color: "teal" }, "teal"],
    [{ kind: "emoji", emoji: "🐶" }, deriveProjectIdentity("stem-lab").color],
    [null, deriveProjectIdentity("stem-lab").color],
  ] as const)("reads the colour of %o", (projectIcon, expected) => {
    expect(projectAccentColor({ title: "stem-lab", projectIcon })).toBe(expected);
  });

  it("never marks a project gray unless its icon is", () => {
    expect(deriveProjectIdentity("kokanko").color).toBe("gray");
    expect(projectAccentColor({ title: "kokanko" })).not.toBe("gray");
    const projectIcon = { kind: "lucide", name: "rocket", color: "gray" } as const;
    expect(projectAccentColor({ title: "kokanko", projectIcon })).toBe("gray");
  });
});
