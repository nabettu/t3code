import type { ProjectIconColor } from "@t3tools/contracts";

import { cn } from "~/lib/utils";
import { projectIconSwatchClassName } from "../../projectIconColors";

/** Marks a project folder and its rows at the sidebar's edge. The parent is `relative`. */
export function SidebarProjectColorBar(props: { color: ProjectIconColor }) {
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-y-1 start-0 w-0.5 rounded-full",
        projectIconSwatchClassName(props.color),
      )}
    />
  );
}
