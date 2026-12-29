import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useColors, useIsDark } from './theme';
import { T } from './ui';

/** Hen drawn in a 100×108 box, facing right. */
function Hen({ x, y, scale, flip, shade }: { x: number; y: number; scale: number; flip?: boolean; shade: string }) {
  return (
    <G transform={`translate(${x} ${y}) scale(${flip ? -scale : scale} ${scale})`}>
      <Ellipse cx={50} cy={106} rx={34} ry={4} fill="#1E5A38" opacity={0.25} />
      <Path d="M42 84V104M42 104L35 106M42 104L49 106M56 84V104M56 104L49 106M56 104L63 106" stroke="#E2A93B" strokeWidth={3} strokeLinecap="round" fill="none" />
      <Path d="M58 14C55 6 62 3 65 8C66 1 74 1 74 8C78 3 84 8 80 16Z" fill="#D4493F" />
      <Path d="M8 44C4 28 14 22 20 32C24 24 32 30 34 42C46 50 53 38 55 26C58 8 82 8 84 26C86 40 90 50 85 64C80 82 64 90 48 88C26 87 11 72 8 44Z" fill="#FFFFFF" />
      <Path d="M30 58C40 48 60 52 65 62C60 78 38 79 30 58Z" fill={shade} />
      <Path d="M83 24L95 30L83 35Z" fill="#E2A93B" />
      <Path d="M79 35C86 35 85 47 80 47C75 47 75 38 79 35Z" fill="#D4493F" />
      <Circle cx={74} cy={25} r={2.8} fill="#262626" />
    </G>
  );
}

/** Scene artwork spans x 0–390 and y -40–420. */
const VIEW = { width: 390, height: 460, top: -40 };
/** Label in scene coordinates: the pill sits at (x, y) and its line runs down to `end`. */
export type Callout = { text: string; x: number; y: number; end: number };
const PILL_HEIGHT = 42;

/** Illustrated farm with labelled callouts, fading into the page background at the bottom. */
export function FarmScene({ width, height, callouts }: { width: number; height: number; callouts: Callout[] }) {
  const c = useColors();
  const dark = useIsDark();
  const sky = dark ? '#1D2B22' : '#DCEFDD';
  // matches preserveAspectRatio="xMidYMax slice"
  const k = Math.max(width / VIEW.width, height / VIEW.height);
  const left = (x: number) => (width - VIEW.width * k) / 2 + x * k;
  const top = (y: number) => height - (VIEW.height + VIEW.top - y) * k;
  return (
    <View style={{ width, height, overflow: 'hidden' }}>
      <Svg width={width} height={height} viewBox="0 -40 390 460" preserveAspectRatio="xMidYMax slice" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.bg} />
            <Stop offset="1" stopColor={sky} />
          </LinearGradient>
          <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.bg} stopOpacity={0} />
            <Stop offset="1" stopColor={c.bg} />
          </LinearGradient>
        </Defs>
        <Rect y={-40} width={390} height={340} fill="url(#sky)" />
        <Circle cx={318} cy={112} r={34} fill={dark ? '#E9E4CE' : '#FBE3A0'} />
        <Path d="M-10 226C60 168 130 184 196 210C262 178 330 176 400 214V420H-10Z" fill="#A9DDB4" />
        <Path d="M46 216V150L96 116L146 150V216Z" fill="#FFFFFF" />
        <Path d="M36 156L96 112L156 156" stroke="#262626" strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <Path d="M78 216V176H114V216Z" fill="#2A7F4D" />
        <Path d="M78 176L114 216M114 176L78 216" stroke="#FFFFFF" strokeWidth={2.5} />
        <Circle cx={96} cy={150} r={9} fill="#262626" />
        <Path d="M-10 262C70 214 168 226 236 246C300 224 350 226 400 244V420H-10Z" fill="#72C98F" />
        <Path d="M-10 326C80 282 190 300 262 308C320 292 360 296 400 306V420H-10Z" fill="#4FAF72" />
        <Hen x={22} y={218} scale={0.98} shade="#E8E6DB" />
        <Hen x={376} y={208} scale={0.86} flip shade="#E8E6DB" />
        <Hen x={114} y={196} scale={1.66} shade="#DFF2E4" />
        <Rect y={330} width={390} height={91} fill="url(#fade)" />
      </Svg>
      {callouts.map((p) => (
        <View key={p.text} style={[s.callout, { left: left(p.x), top: top(p.y) }]}>
          <View style={[s.pill, { backgroundColor: c.card }]}>
            <T v="bodyStrong" style={{ fontSize: 15 }}>{p.text}</T>
          </View>
          <View style={[s.knot, { backgroundColor: c.accent }]} />
          <View style={{ width: 1.5, height: Math.max(0, (p.end - p.y) * k - PILL_HEIGHT), backgroundColor: '#262626' }} />
          <View style={[s.end, { borderColor: c.accent }]} />
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  // zero-width anchor: `left` marks the line, the pill centres on it
  callout: { position: 'absolute', width: 180, marginLeft: -90, alignItems: 'center' },
  pill: { height: PILL_HEIGHT, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 21 },
  knot: { width: 9, height: 9, borderRadius: 5, marginTop: -4 },
  end: { width: 13, height: 13, borderRadius: 7, borderWidth: 3, backgroundColor: '#262626', marginTop: -2 },
});
