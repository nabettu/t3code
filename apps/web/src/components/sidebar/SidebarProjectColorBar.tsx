import { useAtomValue } from "@effect/atom-react";

import { cn } from "~/lib/utils";
import { projectIconSwatchClassName } from "../../projectIconColors";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { projectBarColorAtom } from "../../state/projectBarColor";

/** Marks a project folder and its rows at the sidebar's edge. The parent is `relative`. */
export function SidebarProjectColorBar(props: { group: SidebarProjectSnapshot }) {
  const color = useAtomValue(projectBarColorAtom(props.group));
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-y-1 start-0 w-0.5 rounded-full",
        color.kind === "palette" && projectIconSwatchClassName(color.color),
      )}
      style={color.kind === "logo" ? { backgroundColor: color.css } : undefined}
    />
  );
}
