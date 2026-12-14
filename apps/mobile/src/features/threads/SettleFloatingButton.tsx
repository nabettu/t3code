// oxlint-disable t3code/no-untranslated-copy -- custom-only copy stays English, so rebases never touch the catalogs
import { useRef, useState } from "react";
import { Pressable, useWindowDimensions, View, type ViewInstance } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  makeMutable,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { OverlayPortal } from "../../components/ui/OverlayPortal";
import { useHardwareBack } from "../../lib/backHandler";

// One offset for the app session, shared by every mounted thread screen.
const nudge = makeMutable({ x: 0, y: 0 });
const MAX_LEFT = 240;
const MAX_UP = 160;
const BUTTON_SIZE = 52;
const RIGHT_INSET = 14;
/** Room the working control on the same row leaves free at its right end. */
export const SETTLE_FLOATING_RESERVED = RIGHT_INSET + BUTTON_SIZE + 8;
// Level with the working control's bottom edge, just above the composer.
const COMPOSER_GAP = 2;
const HEADER_GAP = 12;
const CONFIRM_WIDTH = 280;
const CONFIRM_GAP = 8;

interface Confirmation {
  /** Captured on the first tap, so a link swapping the thread cannot change what gets settled. */
  readonly settle: () => void;
  readonly right: number;
  readonly top: number;
  readonly window: { readonly width: number; readonly height: number };
}

function upRoom(room: number) {
  "worklet";
  return Math.min(MAX_UP, Math.max(0, room - BUTTON_SIZE - COMPOSER_GAP - HEADER_GAP));
}

/** A lifted panel pushes it up only once the lift passes the nudge, so it never jumps. */
function shownRise(nudgeY: number, room: number, lifted: number) {
  "worklet";
  return Math.min(Math.max(nudgeY, -upRoom(room)), -lifted);
}

function clamp(value: number, min: number, max: number) {
  "worklet";
  return Math.min(max, Math.max(min, value));
}

/** Sits right above the button, where the thumb already is; a centered alert is far away on an unfolded phone. */
function SettleConfirmation(props: {
  readonly confirmation: Confirmation;
  readonly onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { settle, right, top } = props.confirmation;
  useHardwareBack(true, () => {
    props.onClose();
    return true;
  });
  return (
    <OverlayPortal>
      <View
        className="absolute inset-0"
        accessibilityViewIsModal
        onAccessibilityEscape={props.onClose}
      >
        <Pressable
          accessible={false}
          className="absolute inset-0 bg-backdrop"
          onPress={props.onClose}
        />
        <View
          pointerEvents="box-none"
          className="absolute left-0 top-0 items-end justify-end"
          // Minimums, so a short or narrow screen moves the card over the button, never off-screen.
          style={{
            minWidth: right,
            minHeight: top - CONFIRM_GAP,
            paddingTop: insets.top + CONFIRM_GAP,
            paddingLeft: insets.left + CONFIRM_GAP,
          }}
        >
          <View
            className="gap-4 rounded-3xl border border-border bg-card-alt p-4 shadow-lg shadow-black/20"
            style={{ width: CONFIRM_WIDTH }}
          >
            <View className="gap-1 px-1">
              <AppText accessibilityRole="header" className="font-t3-bold text-foreground">
                Settle this thread?
              </AppText>
              <AppText className="text-sm text-foreground-muted">
                The chat closes and you return to the thread list.
              </AppText>
            </View>
            <View className="flex-row gap-2">
              {/* The secondary tone is the card's own color on dark themes, so the fill comes from here. */}
              <View className="flex-1 rounded-full bg-foreground/10">
                <Button label="No" tone="text" fullWidth onPress={props.onClose} />
              </View>
              <View className="flex-1">
                <Button
                  label="OK"
                  tone="primary"
                  fullWidth
                  onPress={() => {
                    props.onClose();
                    settle();
                  }}
                />
              </View>
            </View>
          </View>
        </View>
      </View>
    </OverlayPortal>
  );
}

/**
 * Bottom-right of the chat, on the working control's row; a drag nudges it out of the way.
 * The upward nudge never takes it past the room left above the composer and its panels.
 */
export function SettleFloatingButton(props: {
  /** Runs once the tap is confirmed. */
  readonly onSettle: () => void;
  readonly lift?: SharedValue<number>;
  /** Height between the header and the composer overlay's top edge. */
  readonly room: SharedValue<number>;
}) {
  const lift = props.lift;
  const room = props.room;
  const window = useWindowDimensions();
  const buttonRef = useRef<ViewInstance>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  // Folding, unfolding or rotating moves the button away from where the card was placed.
  if (
    confirmation !== null &&
    (confirmation.window.width !== window.width || confirmation.window.height !== window.height)
  ) {
    setConfirmation(null);
  }
  const openConfirmation = () => {
    buttonRef.current?.measureInWindow((x, y, width) => {
      setConfirmation({ settle: props.onSettle, right: x + width, top: y, window });
    });
  };
  const start = useSharedValue({ x: 0, y: 0, shownY: 0 });
  const movedY = useSharedValue(false);
  const [pan] = useState(() =>
    Gesture.Pan()
      .minDistance(6)
      .onStart(() => {
        const { x, y } = nudge.get();
        start.set({ x, y, shownY: shownRise(y, room.get(), lift?.get() ?? 0) });
        movedY.set(false);
      })
      .onUpdate((event) => {
        // A sideways drag keeps the saved height, which a short room may be hiding for now.
        if (Math.abs(event.translationY) >= 6) movedY.set(true);
        const { x, y, shownY } = start.get();
        const lifted = lift?.get() ?? 0;
        const ceiling = -upRoom(room.get());
        const dragged = clamp(shownY + event.translationY, ceiling, 0);
        // Only a drag that shows past a panel's lift or a short room's ceiling replaces the
        // saved height; those limits are temporary.
        const keepSaved =
          !movedY.get() ||
          (y > -lifted && dragged >= -lifted) ||
          (y < ceiling && dragged === ceiling);
        nudge.set({
          x: clamp(x + event.translationX, -MAX_LEFT, 0),
          y: keepSaved ? y : dragged,
        });
      }),
  );
  const offsetStyle = useAnimatedStyle(() => {
    const rise = shownRise(nudge.get().y, room.get(), lift?.get() ?? 0);
    return { transform: [{ translateX: nudge.get().x }, { translateY: rise }] };
  });

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        pointerEvents="box-none"
        style={[
          {
            position: "absolute",
            right: RIGHT_INSET,
            top: -(BUTTON_SIZE + COMPOSER_GAP),
            // Below the working control (z-20), so a nudge onto it never steals its taps.
            zIndex: 10,
          },
          offsetStyle,
        ]}
      >
        <Pressable
          ref={buttonRef}
          accessibilityLabel="Settle thread"
          accessibilityRole="button"
          onPress={openConfirmation}
          className="items-center justify-center rounded-full border border-border bg-glass-fallback shadow-md shadow-black/10 active:opacity-70"
          style={{ width: BUTTON_SIZE, height: BUTTON_SIZE }}
        >
          <SymbolView
            name={{ ios: "checkmark.circle", android: "check" }}
            size={24}
            tintColorClassName="accent-icon"
            type="monochrome"
          />
        </Pressable>
        {confirmation === null ? null : (
          <SettleConfirmation confirmation={confirmation} onClose={() => setConfirmation(null)} />
        )}
      </Animated.View>
    </GestureDetector>
  );
}
