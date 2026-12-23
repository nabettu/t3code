import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { HomeProjectScope } from "@t3tools/client-runtime/state/home-project-scopes";
import type { ProjectIconColor } from "@t3tools/contracts";
import { isProjectFaviconFallbackUrl } from "@t3tools/shared/projectFavicon";
import * as Effect from "effect/Effect";
import { AsyncResult, Atom } from "effect/reactivity";

import { projectAccentColor } from "../lib/projectIcon";
import { readLogoColor } from "../lib/readLogoColor";
import { projectFaviconUrlAtom } from "./assets";

export type ProjectBarColor =
  | { readonly kind: "palette"; readonly color: ProjectIconColor }
  | { readonly kind: "logo"; readonly css: string };

const logoColorAtom = Atom.family((src: string) =>
  // An unreadable logo keeps the colour from the project's name.
  Atom.make(Effect.promise(() => readLogoColor(src).catch(() => null))).pipe(Atom.keepAlive),
);

function makeProjectBarColorAtom(scope: HomeProjectScope) {
  const { representative } = scope;
  const named: ProjectBarColor = { kind: "palette", color: projectAccentColor(representative) };
  return Atom.make((get): ProjectBarColor => {
    // The same order in which the folder's icon tries its members.
    for (const project of [representative, ...groupIconFallbacks(scope.projects, representative)]) {
      if (project.projectIcon) return { kind: "palette", color: projectAccentColor(project) };
      const src = get(
        projectFaviconUrlAtom({
          environmentId: project.environmentId,
          cwd: project.workspaceRoot,
          faviconPath: project.faviconPath,
        }),
      );
      if (!src || isProjectFaviconFallbackUrl(src)) continue;
      const css = AsyncResult.getOrElse(get(logoColorAtom(src)), () => null);
      return css ? { kind: "logo", css } : named;
    }
    return named;
  });
}

const atoms = new WeakMap<HomeProjectScope, Atom.Atom<ProjectBarColor>>();

/** One atom per scope object, so a folder's header and all its rows read the logo once. */
export function projectBarColorAtom(scope: HomeProjectScope) {
  let atom = atoms.get(scope);
  if (!atom) atoms.set(scope, (atom = makeProjectBarColorAtom(scope)));
  return atom;
}
