import { useEffect } from 'react';
import { Platform, Pressable } from 'react-native';
import Animated, { Easing, interpolateColor, useAnimatedProps, useAnimatedStyle, useDerivedValue, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { scheduleOnUI } from 'react-native-worklets';
import { between, NEXT_ICONS, outline, type Icon } from './icons.ts';

// In a browser react-native-svg ignores animated colours, so the icon takes the text colour of the box around it.
const WEB = Platform.OS === 'web';
const MORPH = 620; // ms
const SIZE = 58;
const SOFT = { stiffness: 320, damping: 26, mass: 1 };
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

type Look = { icon: Icon; color: string };

function Stroke({ look, i }: { look: SharedValue<Look>; i: number }) {
  const props = useAnimatedProps(() => {
    const [a, b, seen] = look.value.icon.strokes[i];
    return { d: `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`, opacity: seen ** 3, ...(WEB ? {} : { stroke: look.value.color }) };
  });
  return <AnimatedPath animatedProps={props} />;
}

/** A round button whose icon turns into the next one, line by line. */
export function NextButton({ page, ink, label, onPress }: { page: number; ink: string; label: string; onPress: () => void }) {
  const from = useSharedValue<Look>({ icon: NEXT_ICONS[page], color: ink });
  const to = useSharedValue<Look>({ icon: NEXT_ICONS[page], color: ink });
  const step = useSharedValue(1);
  const scale = useSharedValue(1);

  const look = useDerivedValue<Look>(() => ({
    icon: between(from.value.icon, to.value.icon, step.value),
    color: interpolateColor(step.value, [0, 1], [from.value.color, to.value.color]),
  }));

  useEffect(() => {
    const next = { icon: NEXT_ICONS[page], color: ink };
    scheduleOnUI(() => {
      'worklet';
      // Starts from what is on screen, so a fast second tap does not jump.
      from.value = look.value;
      to.value = next;
      step.value = 0;
      step.value = withTiming(1, { duration: MORPH, easing: Easing.inOut(Easing.cubic) });
    });
  }, [page, ink]);

  const press = useAnimatedStyle(() => ({ width: SIZE, height: SIZE, transform: [{ scale: scale.value }], ...(WEB ? { color: look.value.color } : {}) }));
  const ring = useAnimatedProps(() => ({ ...(WEB ? {} : { stroke: look.value.color }) }));
  const body = useAnimatedProps(() => ({ d: outline(look.value.icon), ...(WEB ? {} : { stroke: look.value.color }) }));

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={10} onPress={onPress}
      onPressIn={() => { scale.value = withSpring(0.88, SOFT); }} onPressOut={() => { scale.value = withSpring(1, SOFT); }}>
      <Animated.View style={press}>
        <Svg width={SIZE} height={SIZE} viewBox="0 0 58 58" fill="none" stroke={WEB ? 'currentColor' : undefined} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
          <AnimatedCircle cx={29} cy={29} r={28} strokeWidth={1.2} animatedProps={ring} />
          <AnimatedPath animatedProps={body} />
          {NEXT_ICONS[0].strokes.map((_, i) => <Stroke key={i} look={look} i={i} />)}
        </Svg>
      </Animated.View>
    </Pressable>
  );
}
