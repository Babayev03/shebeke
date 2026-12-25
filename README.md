# Shebeke

Three windows of coloured glass in a dark wooden hall, for your phone. Touch a piece and the sun comes through it. *Shebeke* is the Azerbaijani art of windows made of small pieces of glass in a wooden star pattern, best known from the Palace of the Sheki Khans.

**[Try it in your browser](https://babayev03.github.io/shebeke/)** (needs WebGPU; click the glass, move the mouse to move the light, press space to light everything)

![The three windows: stars, garden and sun](docs/windows.jpg)

There are no images and no 3D model files in the hall. The patterns, the glass, the wood and the light are made in code, and shaders draw them live, at 60 frames per second on an iPhone 14 Pro.

## What it does

- **Tap a piece** and it rises and fills with light from the place you touched. Tap it again and it goes dark.
- **Drag over the glass.** The pieces lean under your finger, and a short trail of light follows it.
- **Tip the phone** and the sun moves: over the glass, through the air and across the floor.
- **Slide the floor** to walk to the next window. A wide screen shows all three.
- **The round button** lets the sun into the whole window, or the night.

## Run it

It needs a development build, because Expo Go does not include WebGPU.

```bash
npm install
npx expo run:ios --device
npm run web                  # in a browser with WebGPU
```

Tested on an iPhone 14 Pro, in Safari and in Chromium. Android has not been tested yet; reports are welcome.

## How it works

Built with [Expo](https://expo.dev), [react-native-webgpu](https://github.com/wcandillon/react-native-webgpu) and [Reanimated](https://github.com/software-mansion/react-native-reanimated).

1. **The pattern** is a set of lines, cut where they cross and by the arch. Every closed face becomes a piece of glass ([`pattern.ts`](src/engine/pattern.ts), [`glass.ts`](src/engine/glass.ts)).
2. **The glass** is followed from the front to the back for every pixel: light bends, bounces off the side walls, takes on more colour the longer its way is, and meets the garden outside ([`shaders.ts`](src/engine/shaders.ts)).
3. **The light map** is a small picture of all the sunlight that comes through the windows. The floor, the air, the dust, the wood and the neighbouring pieces all read their colour from it.
4. **The movement** is plain TypeScript with springs ([`sim.ts`](src/engine/sim.ts)).

To make your own window, add lines and colours to `PATTERNS` in `glass.ts`.

## Tools

These run on a computer, without a phone:

```bash
node tools/shoot.ts shots --windows 0,1,2 --lit none,some,all    # pictures of the windows
node tools/bench.ts                                              # how long one frame takes, at several sizes
python3 tools/sounds.py recordings                               # cuts the glass sounds, see the credits
```

## Thanks

The idea of glass tiles that light up under a finger came from [Glasshive](https://tesseraui.in/components/glasshive) by TesseraUI. Shebeke is a separate work: its code, patterns, hall and words are its own.

## Licence

MIT. The font is [Instrument Serif](https://fonts.google.com/specimen/Instrument+Serif) (SIL Open Font License). The glass sounds are recordings by Gravity Sound (CC BY 4.0), see [credits](assets/sounds/CREDITS.md).
