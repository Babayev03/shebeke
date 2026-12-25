import { InstrumentSerif_400Regular } from '@expo-google-fonts/instrument-serif/400Regular';
import { InstrumentSerif_400Regular_Italic } from '@expo-google-fonts/instrument-serif/400Regular_Italic';
import { useFonts } from 'expo-font';
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { buildWindows } from './src/engine/glass.ts';
import { Sim } from './src/engine/sim.ts';
import { createFeel } from './src/feel';
import { Hall } from './src/Hall';
import { Line } from './src/Line';
import { NextButton } from './src/NextButton';

const NAMES = ['Stars', 'Garden', 'Sun'];
const HINTS = ['Touch the glass.', 'Tip the phone, the light follows.', 'Slide the floor to the next window.', ''];
const WIDE_HINTS = ['Touch the glass.', 'Move the mouse, the light follows.', '', ''];
const INK = '#f4e3c8';
const SUN = 0, MOON = 2; // icons of the button

export default function App() {
  useKeepAwake();
  const [fonts] = useFonts({ Serif: InstrumentSerif_400Regular, SerifItalic: InstrumentSerif_400Regular_Italic });
  const { width: w, height: h } = useWindowDimensions();
  const wide = w / h > 0.8;
  const mesh = useMemo(buildWindows, []);
  const sim = useMemo(() => { const s = new Sim(mesh.pieces); s.show(0, true); return s; }, [mesh]);
  const [page, setPage] = useState(0);
  const [touches, setTouches] = useState(0);
  const [full, setFull] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string>();
  const [speed, setSpeed] = useState('');
  const [measuring, setMeasuring] = useState(false);
  const curtain = useSharedValue(1);
  const curtainLook = useAnimatedStyle(() => ({ opacity: curtain.value }));

  useEffect(() => {
    const feel = createFeel();
    // The button follows the glass, also when the last piece is lit by hand.
    sim.onTap = (t) => { feel(t); setFull(sim.allLit()); };
    return () => { sim.onTap = undefined; };
  }, [sim]);

  // One piece lights by itself, so everyone sees what the glass can do.
  useEffect(() => {
    if (!ready) return;
    curtain.value = withTiming(0, { duration: 1400, easing: Easing.inOut(Easing.ease) });
    const first = setTimeout(() => sim.greet(), 1500);
    return () => clearTimeout(first);
  }, [ready]);

  const go = (next: number) => {
    if (next < 0 || next >= NAMES.length) return;
    sim.show(next);
    setPage(next);
    setFull(sim.allLit(next));
    setTouches((n) => Math.max(n, 6));
  };
  const light = () => { sim.wave(!full); setFull(!full); };

  // shebeke://window/2 opens the second window, lights it and shows the speed. Used to check the app from the Mac.
  useEffect(() => {
    Linking.getInitialURL().then((url) => {
      const n = Number(url?.match(/window\/(\d)/)?.[1]);
      if (n) { setMeasuring(true); go(n - 1); setTimeout(() => { sim.wave(true); setFull(true); }, 2500); }
    }).catch(() => {});
  }, []);

  const latest = useRef({ go, page, light });
  latest.current = { go, page, light };
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const key = (e: KeyboardEvent) => {
      const { go, page, light } = latest.current;
      if (e.key === 'ArrowRight') go(page + 1);
      if (e.key === 'ArrowLeft') go(page - 1);
      if (e.key === ' ') { e.preventDefault(); light(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const hints = wide ? WIDE_HINTS : HINTS, hint = touches < 2 ? 0 : touches < 4 ? 1 : touches < 6 ? 2 : 3;
  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <Hall sim={sim} mesh={mesh} wide={wide} size={{ w, h }} onReady={() => setReady(true)} onError={setError}
        onTouch={() => setTouches((n) => n + 1)} onSlide={(by) => go(page + by)} onSpeed={measuring ? setSpeed : undefined} />

      {fonts && ready && <View pointerEvents="box-none" style={[styles.foot, wide && styles.footWide]}>
        <Pressable style={styles.words} onLongPress={() => setMeasuring(!measuring)}>
          <View style={styles.hint}>{hints.map((text, i) => <Line key={i} text={text} active={i === hint} style={styles.small} />)}</View>
          <View style={styles.name}>{wide ? <Line text="Shebeke" active style={styles.big} /> : NAMES.map((n, i) => <Line key={n} text={n} active={i === page} style={styles.big} />)}</View>
        </Pressable>
        <NextButton page={full ? MOON : SUN} ink={INK} label={full ? 'Let the night in' : 'Let the sun in'} onPress={light} />
      </View>}

      {measuring && <Text style={styles.speed}>{speed || '…'}</Text>}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.curtain, curtainLook]} />
      {error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(10,4,0,0.85)', textShadowRadius: 14, textShadowOffset: { width: 0, height: 0 } };
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0d0806', overflow: 'hidden', userSelect: 'none' },
  curtain: { backgroundColor: '#0d0806' },
  foot: { position: 'absolute', left: 26, right: 26, bottom: 40, flexDirection: 'row', alignItems: 'flex-end' },
  footWide: { left: 56, right: 56, bottom: 36 },
  words: { flex: 1, marginRight: 20 },
  hint: { height: 26 },
  name: { height: 54 },
  small: { fontFamily: 'SerifItalic', fontSize: 19, lineHeight: 24, color: INK, ...shadow },
  big: { fontFamily: 'Serif', fontSize: 52, lineHeight: 56, letterSpacing: -0.5, color: INK, ...shadow },
  speed: { position: 'absolute', top: 64, alignSelf: 'center', color: INK, fontSize: 13 },
  error: { position: 'absolute', top: '45%', width: '100%', textAlign: 'center', color: INK, padding: 24, fontSize: 16 },
});
