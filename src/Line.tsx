import { useEffect } from 'react';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import type { TextStyle } from 'react-native';

/** Text that fades in when it is its turn, and out when it is not. */
export function Line({ text, active, style }: { text: string; active: boolean; style: TextStyle }) {
  const seen = useSharedValue(0);
  useEffect(() => {
    seen.value = active ? withDelay(260, withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) })) : withTiming(0, { duration: 240 });
  }, [active]);
  const look = useAnimatedStyle(() => ({ opacity: seen.value, transform: [{ translateY: (1 - seen.value) * 5 }] }));
  return <Animated.Text accessibilityElementsHidden={!active} style={[{ position: 'absolute', left: 0, right: 0, bottom: 0 }, style, look]}>{text}</Animated.Text>;
}
