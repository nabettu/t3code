import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { ProjectIconColor } from "@t3tools/contracts";
import { isProjectFaviconFallbackUrl } from "@t3tools/shared/projectFavicon";
import * as Effect from "effect/Effect";
import { AsyncResult, Atom } from "effect/reactivity";

import { readLogoColor } from "../assets/logoColor";
import { projectAccentColor } from "../projectIdentity";
import type { SidebarProjectSnapshot } from "../sidebarProjectGrouping";
import { projectFaviconUrlAtom } from "./assets";

export type ProjectBarColor =
  | { readonly kind: "palette"; readonly color: ProjectIconColor }
  | { readonly kind: "logo"; readonly css: string };

const logoColorAtom = Atom.family((src: string) =>
  // An unreadable logo keeps the colour from the project's name.
  Atom.make(Effect.promise(() => readLogoColor(src).catch(() => null))).pipe(Atom.keepAlive),
);

function makeProjectBarColorAtom(group: SidebarProjectSnapshot) {
  const named: ProjectBarColor = { kind: "palette", color: projectAccentColor(group) };
  return Atom.make((get): ProjectBarColor => {
    // The same order in which the folder's icon tries its members.
    for (const project of [group, ...groupIconFallbacks(group.memberProjects, group)]) {
      if (project.projectIcon) {
        return { kind: "palette", color: projectAccentColor(project) };
      }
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

const atoms = new WeakMap<SidebarProjectSnapshot, Atom.Atom<ProjectBarColor>>();

/** One atom per group object, so a folder's header and all its rows read the logo once. */
export function projectBarColorAtom(group: SidebarProjectSnapshot) {
  let atom = atoms.get(group);
  if (!atom) atoms.set(group, (atom = makeProjectBarColorAtom(group)));
  return atom;
}
