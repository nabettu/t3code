import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";

export const PROJECT_GRID_ICON_SIZE = 60;
const MIN_TILE_WIDTH = 92;

export function projectGridColumns(width: number): number {
  return Math.max(4, Math.floor(width / MIN_TILE_WIDTH));
}

export function ProjectGridTile(props: {
  readonly label: string;
  readonly icon: ReactNode;
  readonly badge?: number;
  readonly widthPercent: number;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      className={cn("items-center gap-1.5 px-1 py-2.5", props.disabled && "opacity-45")}
      style={{ width: `${props.widthPercent}%` }}
    >
      <View>
        <View
          className="items-center justify-center overflow-hidden bg-grouped-card"
          style={{
            width: PROJECT_GRID_ICON_SIZE,
            height: PROJECT_GRID_ICON_SIZE,
            borderRadius: PROJECT_GRID_ICON_SIZE * 0.25,
          }}
        >
          {props.icon}
        </View>
        {props.badge !== undefined ? (
          <View className="absolute -right-1.5 -top-1.5 h-5 min-w-5 items-center justify-center rounded-full bg-foreground px-1">
            <Text className="text-[11px] font-t3-bold text-screen">{props.badge}</Text>
          </View>
        ) : null}
      </View>
      <Text className="text-center text-xs leading-snug text-foreground" numberOfLines={1}>
        {props.label}
      </Text>
    </Pressable>
  );
}
