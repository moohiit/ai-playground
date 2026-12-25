import { useState, type ReactNode } from "react";
import {
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";

type TapState = { pressed: boolean };

/**
 * A Pressable whose `style` (and `children`) may depend on the pressed state.
 *
 * NativeWind wraps Pressable to support className, and in this setup a
 * `style={({ pressed }) => …}` function was dropped on the floor — chips
 * rendered with no layout at all (icon stacked over label, no pill). Tap
 * tracks the pressed state itself and always hands Pressable a plain style.
 */
export function Tap({
  style,
  children,
  onPressIn,
  onPressOut,
  ...rest
}: Omit<PressableProps, "style" | "children"> & {
  style?: StyleProp<ViewStyle> | ((state: TapState) => StyleProp<ViewStyle>);
  children?: ReactNode | ((state: TapState) => ReactNode);
}) {
  const [pressed, setPressed] = useState(false);
  const state = { pressed };
  return (
    <Pressable
      {...rest}
      onPressIn={(e: GestureResponderEvent) => {
        setPressed(true);
        onPressIn?.(e);
      }}
      onPressOut={(e: GestureResponderEvent) => {
        setPressed(false);
        onPressOut?.(e);
      }}
      style={typeof style === "function" ? style(state) : style}
    >
      {typeof children === "function" ? children(state) : children}
    </Pressable>
  );
}
