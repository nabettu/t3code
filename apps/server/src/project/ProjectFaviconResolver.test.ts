import * as NodeServices from "@effect/platform-node/NodeServices";
import { it, describe, expect } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Tracer from "effect/Tracer";

import * as WorkspacePaths from "../workspace/WorkspacePaths.ts";
import * as ProjectFaviconResolver from "./ProjectFaviconResolver.ts";
import * as T3ProjectFileLoader from "./T3ProjectFileLoader.ts";

const layerTest = Layer.empty.pipe(
  Layer.provideMerge(
    ProjectFaviconResolver.layer.pipe(
      Layer.provide(WorkspacePaths.layer),
      Layer.provide(T3ProjectFileLoader.layer),
    ),
  ),
  Layer.provideMerge(NodeServices.layer),
);

const makeTempDir = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  return yield* fileSystem.makeTempDirectoryScoped({
    prefix: "t3code-project-favicon-",
  });
});

const writeTextFile = Effect.fn("writeTextFile")(function* (
  cwd: string,
  relativePath: string,
  contents: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const absolutePath = path.join(cwd, relativePath);
  yield* fileSystem
    .makeDirectory(path.dirname(absolutePath), { recursive: true })
    .pipe(Effect.orDie);
  yield* fileSystem.writeFileString(absolutePath, contents).pipe(Effect.orDie);
});

const makeRecordingTracer = () => {
  const ended: Array<Tracer.NativeSpan> = [];
  const tracer = Tracer.make({
    span: (options) => {
      const span = new Tracer.NativeSpan(options);
      const end = span.end.bind(span);
      span.end = (endTime, exit) => {
        end(endTime, exit);
        ended.push(span);
      };
      return span;
    },
  });
  return { ended, tracer };
};
const writeAppIconSet = Effect.fn("writeAppIconSet")(function* (
  cwd: string,
  relativePath: string,
  images: ReadonlyArray<{ readonly filename: string; readonly [key: string]: unknown }>,
) {
  yield* writeTextFile(cwd, `${relativePath}/Contents.json`, JSON.stringify({ images }));
  for (const image of images) {
    yield* writeTextFile(cwd, `${relativePath}/${image.filename}`, "icon");
  }
});

const makeResolverWithFileSystem = (fileSystem: FileSystem.FileSystem) =>
  ProjectFaviconResolver.ProjectFaviconResolver.pipe(
    Effect.provide(
      Layer.fresh(ProjectFaviconResolver.layer).pipe(
        Layer.provide([Layer.fresh(WorkspacePaths.layer), Layer.fresh(T3ProjectFileLoader.layer)]),
        Layer.provide(Layer.succeed(FileSystem.FileSystem, fileSystem)),
      ),
    ),
  );

it.layer(layerTest)("ProjectFaviconResolverLive", (it) => {
  describe("tracing", () => {
    it.effect("records favicon candidate probes as routine spans that never end interrupted", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(cwd, "public/favicon.svg", "<svg>favicon</svg>");
        const { ended, tracer } = makeRecordingTracer();

        yield* resolver.resolvePath(cwd).pipe(Effect.withTracer(tracer));

        const probes = ended.filter(
          (span) =>
            span.name === "ProjectFaviconResolver.findExistingFile" ||
            span.name === "WorkspacePaths.resolveRelativePathWithinRoot",
        );
        expect(probes.length).toBeGreaterThan(0);
        expect(
          probes.filter(
            (span) => span.status._tag === "Ended" && Exit.hasInterrupts(span.status.exit),
          ).length,
        ).toBe(0);
        expect(probes.every((span) => span.attributes.get("t3.trace.routine") === true)).toBe(true);
      }),
    );
  });

  describe("resolvePath", () => {
    it.effect("prefers a t3.json iconPath over well-known files", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(cwd, "t3.json", '{ "iconPath": "brand/mark.svg" }');
        yield* writeTextFile(cwd, "brand/mark.svg", "<svg>mark</svg>");
        yield* writeTextFile(cwd, "favicon.svg", "<svg>favicon</svg>");

        const resolved = yield* resolver.resolvePath(cwd);

        expect(resolved).not.toBeNull();
        expect(resolved).toBe(path.join(cwd, "brand", "mark.svg"));
      }),
    );

    it.effect("finds the favicon of a Vite app in a web/ folder", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(cwd, "web/public/favicon.svg", "<svg>favicon</svg>");

        const resolved = yield* resolver.resolvePath(cwd);

        expect(resolved).toBe(path.join(cwd, "web", "public", "favicon.svg"));
      }),
    );

    it.effect("resolves an icon declared in web/index.html from web/public", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(cwd, "web/index.html", '<link rel="icon" href="/brand.svg">');
        yield* writeTextFile(cwd, "web/public/brand.svg", "<svg>brand</svg>");

        const resolved = yield* resolver.resolvePath(cwd);

        expect(resolved).toBe(path.join(cwd, "web", "public", "brand.svg"));
      }),
    );

    it.effect("uses a saved project favicon outside the workspace", () =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const cwd = yield* makeTempDir;
        const pictures = yield* makeTempDir;
        yield* writeTextFile(pictures, "custom.png", "image");
        const externalPath = path.join(pictures, "custom.png");

        const resolved = yield* resolver.resolvePath(cwd, externalPath);

        expect(resolved).toBe(externalPath);
      }),
    );

    it.effect("does not resolve a t3.json iconPath outside the workspace root", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const parent = yield* makeTempDir;
        const cwd = `${parent}/app`;
        yield* writeTextFile(parent, "secret.svg", "<svg>secret</svg>");
        yield* writeTextFile(cwd, "t3.json", '{ "iconPath": "../secret.svg" }');

        const resolved = yield* resolver.resolvePath(cwd);

        expect(resolved).toBeNull();
      }),
    );

    it.effect("resolves icon hrefs from project source files", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(
          cwd,
          "index.html",
          `<link rel="icon" href="data:image/png;base64,${"A".repeat(5000)}">
<link rel="icon" href="https://cdn.example.com/icon.svg">
<link rel="icon" href="/missing.svg">
<link rel="icon" href="//cdn.example.com/icon.svg">
<link rel="icon" href="/index.html/icon.svg">
<link rel="icon" href="/a%00b.svg">
<link rel="icon" href="/brand/logo.svg#mark">
<link rel="icon" href="/brand/late.svg">`,
        );
        yield* writeTextFile(cwd, "public/brand/logo.svg", "<svg>brand</svg>");
        yield* writeTextFile(cwd, "public/brand/late.svg", "<svg>late</svg>");
        yield* writeTextFile(cwd, "public/cdn.example.com/icon.svg", "<svg>cdn</svg>");
        yield* writeTextFile(cwd, "web/favicon.png", "flutter");

        const resolved = yield* resolver.resolvePath(cwd);

        expect(resolved).not.toBeNull();
        expect(resolved).toBe((yield* Path.Path).join(cwd, "public", "brand", "logo.svg"));

        // A cached icon whose `public` folder became a file falls back instead of failing.
        yield* (yield* FileSystem.FileSystem).remove((yield* Path.Path).join(cwd, "public"), {
          recursive: true,
        });
        yield* writeTextFile(cwd, "public", "not a folder");
        expect(yield* resolver.resolvePath(cwd)).toBe(
          (yield* Path.Path).join(cwd, "web", "favicon.png"),
        );

        const flutterCwd = yield* makeTempDir;
        yield* writeTextFile(flutterCwd, "web/favicon.png", "flutter");
        expect(yield* resolver.resolvePath(flutterCwd)).toBe(
          (yield* Path.Path).join(flutterCwd, "web", "favicon.png"),
        );

        const paddedCwd = yield* makeTempDir;
        yield* writeTextFile(
          paddedCwd,
          "index.html",
          '<link rel="icon" href=" brand/custom.svg ">',
        );
        yield* writeTextFile(paddedCwd, "brand/custom.svg", "<svg>custom</svg>");
        expect(yield* resolver.resolvePath(paddedCwd)).toBe(
          (yield* Path.Path).join(paddedCwd, "brand", "custom.svg"),
        );

        const tokenListCwd = yield* makeTempDir;
        yield* writeTextFile(
          tokenListCwd,
          "index.html",
          `<link rel="apple-touch-icon" href="touch.svg"><link rel="icon's" href="touch.svg"><link rel="Icon\tshortcut" href="brand.svg">`,
        );
        yield* writeTextFile(tokenListCwd, "touch.svg", "<svg>touch</svg>");
        yield* writeTextFile(tokenListCwd, "brand.svg", "<svg>brand</svg>");
        expect(yield* resolver.resolvePath(tokenListCwd)).toBe(
          (yield* Path.Path).join(tokenListCwd, "brand.svg"),
        );

        const unquotedCwd = yield* makeTempDir;
        yield* writeTextFile(
          unquotedCwd,
          "index.html",
          `<link rel=stylesheet data-rel=icon href=app.css><link href=app.css rel=icon/><link rel=icon href={icon} /><link rel=icon data-href=app.css title="href=app.css" href=brand.svg/>`,
        );
        yield* writeTextFile(unquotedCwd, "app.css", "body {}");
        yield* writeTextFile(unquotedCwd, "brand.svg", "<svg>brand</svg>");
        expect(yield* resolver.resolvePath(unquotedCwd)).toBe(
          (yield* Path.Path).join(unquotedCwd, "brand.svg"),
        );

        const quotedValueCwd = yield* makeTempDir;
        yield* writeTextFile(
          quotedValueCwd,
          "index.html",
          `<link rel="icon" title='preview href=app.css < primary' media="(width > 600px)" href="brand.svg">`,
        );
        yield* writeTextFile(quotedValueCwd, "app.css", "body {}");
        yield* writeTextFile(quotedValueCwd, "brand.svg", "<svg>brand</svg>");
        expect(yield* resolver.resolvePath(quotedValueCwd)).toBe(
          (yield* Path.Path).join(quotedValueCwd, "brand.svg"),
        );

        const unquotedQuoteCwd = yield* makeTempDir;
        yield* writeTextFile(
          unquotedQuoteCwd,
          "index.html",
          `<link rel=stylesheet title=O'Reilly><link rel="icon" href="brand.svg"><!-- it's -->`,
        );
        yield* writeTextFile(unquotedQuoteCwd, "brand.svg", "<svg>brand</svg>");
        expect(yield* resolver.resolvePath(unquotedQuoteCwd)).toBe(
          (yield* Path.Path).join(unquotedQuoteCwd, "brand.svg"),
        );

        const encodedCwd = yield* makeTempDir;
        yield* writeTextFile(encodedCwd, "index.html", '<link rel="icon" href="/team%20mark.svg">');
        yield* writeTextFile(encodedCwd, "public/team mark.svg", "<svg>team</svg>");
        expect(yield* resolver.resolvePath(encodedCwd)).toBe(
          (yield* Path.Path).join(encodedCwd, "public", "team mark.svg"),
        );

        for (const [href, filename, rel = "icon"] of [
          ["/brand/logo.svg&#35;mark", "logo.svg"],
          ["/brand/design&amp;dev.svg&#x3f;v=2", "design&dev.svg"],
          ["/brand/logo%23mark.svg&quest;v=2", "logo#mark.svg"],
          ["/brand/&#128;.svg", "\u20ac.svg"],
          ["/brand/design&amp-dev.svg", "design&-dev.svg"],
          ["/brand/a&copy=b.svg", "a&copy=b.svg"],
          ["/brand/&ampdev.svg", "&ampdev.svg"],
          ["/brand/&apos.svg", "&apos.svg"],
          ["/brand/primary.svg", "primary.svg", "ic&#111;n"],
          ["/brand/secondary.svg", "secondary.svg", "shortcut&Tab;icon"],
        ] as const) {
          const entityCwd = yield* makeTempDir;
          yield* writeTextFile(entityCwd, "index.html", `<link rel="${rel}" href="${href}">`);
          yield* writeTextFile(entityCwd, `public/brand/${filename}`, "<svg>brand</svg>");
          expect(yield* resolver.resolvePath(entityCwd), href).toBe(
            (yield* Path.Path).join(entityCwd, "public", "brand", filename),
          );
        }

        const jsxCwd = yield* makeTempDir;
        yield* writeTextFile(
          jsxCwd,
          "app/root.tsx",
          '<link rel="shortcut&Tab;icon" href="/brand/other.svg" /><link rel="icon" href="/brand/a&amp-b.svg" />',
        );
        yield* writeTextFile(jsxCwd, "public/brand/other.svg", "<svg>other</svg>");
        yield* writeTextFile(jsxCwd, "public/brand/a&amp-b.svg", "<svg>brand</svg>");
        expect(yield* resolver.resolvePath(jsxCwd)).toBe(
          (yield* Path.Path).join(jsxCwd, "public", "brand", "a&amp-b.svg"),
        );

        // A regex holding `/*` must not hide the live declarations from the comment scan.
        const commentedCwd = yield* makeTempDir;
        yield* writeTextFile(
          commentedCwd,
          "app/root.tsx",
          `const special = /[/*]/;
if (import.meta.env.DEV) /[/*]/.test("x");
// { rel: "icon", href: "/old.svg" },
export const links = () => [
  { rel: "icon", href: "/current.svg" /* primary */ },
  { rel: "icon", href: "/secondary.svg" },
];
export const Head = () => <head>{/* <link rel="icon" href="/old.svg" /> */}</head>;`,
        );
        yield* writeTextFile(commentedCwd, "public/old.svg", "<svg>old</svg>");
        yield* writeTextFile(commentedCwd, "public/current.svg", "<svg>current</svg>");
        yield* writeTextFile(commentedCwd, "public/secondary.svg", "<svg>secondary</svg>");
        expect(yield* resolver.resolvePath(commentedCwd)).toBe(
          (yield* Path.Path).join(commentedCwd, "public", "current.svg"),
        );

        const malformedCwd = yield* makeTempDir;
        yield* writeTextFile(malformedCwd, "index.html", '<link rel="icon" href="/100%.svg">');
        yield* writeTextFile(malformedCwd, "public/100%.svg", "<svg>100</svg>");
        expect(yield* resolver.resolvePath(malformedCwd)).toBe(
          (yield* Path.Path).join(malformedCwd, "public", "100%.svg"),
        );
      }),
    );

    // regression: #5538 favicon resolution pinned the event loop
    it.effect("skips icon metadata without an href and keeps scanning", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(
          cwd,
          "src/root.tsx",
          `const links = [{ rel: "icon" }, { rel: "icon", href: "/brand/logo.svg" }];`,
        );
        yield* writeTextFile(cwd, "public/brand/logo.svg", "<svg>brand</svg>");

        const resolved = yield* resolver.resolvePath(cwd);

        expect(resolved).not.toBeNull();
        expect(resolved).toBe((yield* Path.Path).join(cwd, "public", "brand", "logo.svg"));
      }),
    );

    it.effect("uses the icon an Expo app.json declares", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(
          cwd,
          "app.json",
          JSON.stringify({ expo: { icon: "./images/brand-icon.png" } }),
        );
        yield* writeTextFile(cwd, "images/brand-icon.png", "icon");

        expect(yield* resolver.resolvePath(cwd)).toBe(path.join(cwd, "images/brand-icon.png"));
      }),
    );

    it.effect("prefers the iOS icon an Expo app.json declares", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(
          cwd,
          "app.json",
          JSON.stringify({ expo: { icon: "./common.png", ios: { icon: "./ios.png" } } }),
        );
        yield* writeTextFile(cwd, "common.png", "icon");
        yield* writeTextFile(cwd, "ios.png", "icon");

        expect(yield* resolver.resolvePath(cwd)).toBe(path.join(cwd, "ios.png"));
      }),
    );

    it.effect("uses the light variant of an Expo iOS icon", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(
          cwd,
          "app.json",
          JSON.stringify({ expo: { ios: { icon: { dark: "./dark.png", light: "./light.png" } } } }),
        );
        yield* writeTextFile(cwd, "dark.png", "icon");
        yield* writeTextFile(cwd, "light.png", "icon");

        expect(yield* resolver.resolvePath(cwd)).toBe(path.join(cwd, "light.png"));
      }),
    );

    it.effect("reads an Expo app.json without the expo wrapper", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(cwd, "app.json", JSON.stringify({ icon: "./images/main.png" }));
        yield* writeTextFile(cwd, "images/main.png", "icon");

        expect(yield* resolver.resolvePath(cwd)).toBe(path.join(cwd, "images/main.png"));
      }),
    );

    it.effect("ignores an Expo icon outside the workspace", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const parent = yield* makeTempDir;
        const cwd = path.join(parent, "workspace");
        yield* writeTextFile(parent, "secret.png", "icon");
        yield* writeTextFile(cwd, "app.json", JSON.stringify({ expo: { icon: "../secret.png" } }));

        expect(yield* resolver.resolvePath(cwd)).toBeNull();
      }),
    );

    it.effect("bounds the reads an app icon search makes across many catalogs", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const cwd = yield* makeTempDir;
        for (let index = 0; index < 300; index += 1) {
          yield* writeTextFile(
            cwd,
            `Catalog${index}.xcassets/AppIcon.appiconset/Contents.json`,
            JSON.stringify({ images: [] }),
          );
        }
        let reads = 0;
        const resolver = yield* makeResolverWithFileSystem(
          FileSystem.FileSystem.of({
            ...fileSystem,
            readDirectory: (...args) => {
              reads += 1;
              return fileSystem.readDirectory(...args);
            },
            readFileString: (filePath, encoding) => {
              if (filePath.endsWith("Contents.json")) reads += 1;
              return fileSystem.readFileString(filePath, encoding);
            },
          }),
        );

        expect(yield* resolver.resolvePath(cwd)).toBeNull();
        expect(reads).toBeLessThanOrEqual(3 * 256);
      }),
    );

    it.effect("finds an app icon among hundreds of catalogs or sibling folders", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const manyCatalogs = yield* makeTempDir;
        yield* writeAppIconSet(manyCatalogs, "A.xcassets/AppIcon.appiconset", [
          { filename: "icon.png", idiom: "universal", size: "1024x1024" },
        ]);
        const manyFolders = yield* makeTempDir;
        yield* writeAppIconSet(manyFolders, "A/Assets.xcassets/AppIcon.appiconset", [
          { filename: "icon.png", idiom: "universal", size: "1024x1024" },
        ]);
        for (let index = 0; index < 255; index += 1) {
          yield* writeTextFile(manyCatalogs, `Extra${index}.xcassets/README`, "");
          yield* writeTextFile(manyFolders, `Extra${index}/README`, "");
        }

        expect(yield* resolver.resolvePath(manyCatalogs)).toBe(
          path.join(manyCatalogs, "A.xcassets/AppIcon.appiconset/icon.png"),
        );
        expect(yield* resolver.resolvePath(manyFolders)).toBe(
          path.join(manyFolders, "A/Assets.xcassets/AppIcon.appiconset/icon.png"),
        );
      }),
    );

    it.effect("finds the first app icon set even when a catalog holds hundreds", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeAppIconSet(cwd, "App/Assets.xcassets/AppIcon.appiconset", [
          { filename: "icon.png", idiom: "universal", size: "1024x1024" },
        ]);
        for (let index = 0; index < 254; index += 1) {
          yield* writeTextFile(
            cwd,
            `App/Assets.xcassets/Extra${index}.appiconset/Contents.json`,
            JSON.stringify({ images: [] }),
          );
        }

        expect(yield* resolver.resolvePath(cwd)).toBe(
          path.join(cwd, "App/Assets.xcassets/AppIcon.appiconset/icon.png"),
        );
      }),
    );

    it.effect("tolerates a malformed app.json", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(cwd, "app.json", "{ not json");
        yield* writeAppIconSet(cwd, "App/Assets.xcassets/AppIcon.appiconset", [
          { filename: "icon.png", idiom: "universal", size: "1024x1024" },
        ]);

        expect(yield* resolver.resolvePath(cwd)).toBe(
          path.join(cwd, "App/Assets.xcassets/AppIcon.appiconset/icon.png"),
        );
      }),
    );

    it.effect("finds app icons in native, React Native, and Capacitor layouts", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        for (const catalog of [
          "MyApp/Assets.xcassets",
          "ios/MyApp/Images.xcassets",
          "ios/App/App/Assets.xcassets",
          "apps/ios/MyApp/Assets.xcassets",
        ]) {
          const cwd = yield* makeTempDir;
          yield* writeAppIconSet(cwd, `${catalog}/AppIcon.appiconset`, [
            { filename: "icon.png", idiom: "universal", size: "1024x1024" },
          ]);

          expect(yield* resolver.resolvePath(cwd)).toBe(
            path.join(cwd, catalog, "AppIcon.appiconset/icon.png"),
          );
        }
      }),
    );

    it.effect("picks the smallest app icon that stays sharp", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeAppIconSet(cwd, "App/Assets.xcassets/AppIcon.appiconset", [
          { filename: "20.png", idiom: "iphone", scale: "2x", size: "20x20" },
          { filename: "60.png", idiom: "iphone", scale: "2x", size: "60x60" },
          { filename: "60@3.png", idiom: "iphone", scale: "3x", size: "60x60" },
          { filename: "1024.png", idiom: "ios-marketing", scale: "1x", size: "1024x1024" },
        ]);

        expect(yield* resolver.resolvePath(cwd)).toBe(
          path.join(cwd, "App/Assets.xcassets/AppIcon.appiconset/60.png"),
        );
      }),
    );

    it.effect("skips dark and tinted app icon variants", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeAppIconSet(cwd, "App/Assets.xcassets/AppIcon.appiconset", [
          {
            appearances: [{ appearance: "luminosity", value: "dark" }],
            filename: "dark.png",
            idiom: "universal",
            size: "1024x1024",
          },
          { filename: "light.png", idiom: "universal", size: "1024x1024" },
        ]);

        expect(yield* resolver.resolvePath(cwd)).toBe(
          path.join(cwd, "App/Assets.xcassets/AppIcon.appiconset/light.png"),
        );
      }),
    );

    it.effect("treats empty app icon appearances as the default icon", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeAppIconSet(cwd, "App/Assets.xcassets/AppIcon.appiconset", [
          { appearances: [], filename: "icon.png", idiom: "universal", size: "1024x1024" },
        ]);

        expect(yield* resolver.resolvePath(cwd)).toBe(
          path.join(cwd, "App/Assets.xcassets/AppIcon.appiconset/icon.png"),
        );
      }),
    );

    it.effect("bounds the file checks for images an app icon set lists", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(
          cwd,
          "App/Assets.xcassets/AppIcon.appiconset/Contents.json",
          JSON.stringify({
            images: Array.from({ length: 1000 }, (_, index) => ({ filename: `${index}.png` })),
          }),
        );
        let checks = 0;
        const resolver = yield* makeResolverWithFileSystem(
          FileSystem.FileSystem.of({
            ...fileSystem,
            stat: (filePath) => {
              if (filePath.includes(".appiconset")) checks += 1;
              return fileSystem.stat(filePath);
            },
          }),
        );

        expect(yield* resolver.resolvePath(cwd)).toBeNull();
        expect(checks).toBeLessThanOrEqual(256);
      }),
    );

    it.effect("prefers the app's icon over its extensions and alternates", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        const image = [{ filename: "icon.png", idiom: "universal", size: "1024x1024" }];
        yield* writeAppIconSet(cwd, "AppWatch/Assets.xcassets/AppIcon.appiconset", image);
        yield* writeAppIconSet(cwd, "AppWidget/Assets.xcassets/AppIcon.appiconset", image);
        yield* writeAppIconSet(cwd, "Zebra/Assets.xcassets/AppIcon-blue.appiconset", image);
        yield* writeAppIconSet(cwd, "Zebra/Assets.xcassets/AppIcon.appiconset", image);

        expect(yield* resolver.resolvePath(cwd)).toBe(
          path.join(cwd, "Zebra/Assets.xcassets/AppIcon.appiconset/icon.png"),
        );
      }),
    );

    it.effect("skips an app icon set with no image and keeps looking", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(
          cwd,
          "App/Assets.xcassets/AppIcon.appiconset/Contents.json",
          JSON.stringify({ images: [{ idiom: "universal", size: "1024x1024" }] }),
        );
        yield* writeAppIconSet(cwd, "Other/Assets.xcassets/AppIcon.appiconset", [
          { filename: "icon.png", idiom: "universal", size: "1024x1024" },
        ]);

        expect(yield* resolver.resolvePath(cwd)).toBe(
          path.join(cwd, "Other/Assets.xcassets/AppIcon.appiconset/icon.png"),
        );
      }),
    );

    it.effect("does not search dependency folders for app icons", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const cwd = yield* makeTempDir;
        for (const dependency of ["node_modules/pkg", "ios/Pods/Lib", "build/App"]) {
          yield* writeAppIconSet(cwd, `${dependency}/Assets.xcassets/AppIcon.appiconset`, [
            { filename: "icon.png", idiom: "universal", size: "1024x1024" },
          ]);
        }

        expect(yield* resolver.resolvePath(cwd)).toBeNull();
      }),
    );

    it.effect("uses the Android icon an Expo app.json declares", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(
          cwd,
          "app.json",
          JSON.stringify({ expo: { android: { icon: "./android-icon.png" } } }),
        );
        yield* writeTextFile(cwd, "android-icon.png", "icon");

        expect(yield* resolver.resolvePath(cwd)).toBe(path.join(cwd, "android-icon.png"));
      }),
    );

    it.effect("finds launcher icons in Android layouts", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        for (const icon of [
          "android/app/src/main/res/mipmap-xhdpi/ic_launcher.png",
          "app/src/main/res/mipmap-xxxhdpi/ic_launcher.webp",
        ]) {
          const cwd = yield* makeTempDir;
          yield* writeTextFile(cwd, icon, "icon");

          expect(yield* resolver.resolvePath(cwd)).toBe(path.join(cwd, icon));
        }
      }),
    );

    it.effect("picks the smallest launcher icon that stays sharp", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        for (const density of ["mdpi", "hdpi", "xhdpi", "xxxhdpi"]) {
          yield* writeTextFile(cwd, `app/src/main/res/mipmap-${density}/ic_launcher.png`, "icon");
        }

        expect(yield* resolver.resolvePath(cwd)).toBe(
          path.join(cwd, "app/src/main/res/mipmap-xhdpi/ic_launcher.png"),
        );
      }),
    );

    it.effect("ignores adaptive launcher icons that are only XML", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(cwd, "app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml", "<xml />");

        expect(yield* resolver.resolvePath(cwd)).toBeNull();
      }),
    );

    it.effect("prefers existing web icons over app icons", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const cwd = yield* makeTempDir;
        yield* writeTextFile(cwd, "public/favicon.svg", "<svg>web</svg>");
        yield* writeAppIconSet(cwd, "App/Assets.xcassets/AppIcon.appiconset", [
          { filename: "icon.png", idiom: "universal", size: "1024x1024" },
        ]);

        expect(yield* resolver.resolvePath(cwd)).toBe(path.join(cwd, "public/favicon.svg"));
      }),
    );

    it.effect("skips icon metadata paths outside the workspace", () =>
      Effect.gen(function* () {
        const resolver = yield* ProjectFaviconResolver.ProjectFaviconResolver;
        const path = yield* Path.Path;
        const root = yield* makeTempDir;
        const cwd = path.join(root, "parent", "workspace");
        yield* writeTextFile(root, "outside.svg", "<svg>two-levels-up</svg>");
        yield* writeTextFile(root, "parent/outside.svg", "<svg>one-level-up</svg>");
        yield* writeTextFile(
          cwd,
          "index.html",
          '<link rel="icon" href="../../outside.svg"><link rel="icon" href="/%2e%2e%2f%2e%2e%2foutside.svg">',
        );
        yield* writeTextFile(cwd, "src/index.html", '<link rel="icon" href="../../outside.svg">');

        const resolved = yield* resolver.resolvePath(cwd);

        expect(resolved).toBeNull();
      }),
    );
  });
});
