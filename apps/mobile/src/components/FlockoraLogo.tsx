import Svg, { Circle, Path, Rect } from 'react-native-svg';

export function FlockoraMark({ size = 56, variant = 'light' }: { size?: number; variant?: 'light' | 'dark' }) {
  const bg = variant === 'light' ? '#183C32' : '#F7F6F0';
  const mark = variant === 'light' ? '#F7F6F0' : '#183C32';
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512" fill="none">
      <Rect width="512" height="512" rx="112" fill={bg} />
      <Path
        d="M160 332V216C160 154 210 108 272 108H318C326 108 332 114 332 122C332 146 314 166 290 170L346 196C354 200 356 210 350 217L322 248C302 270 274 282 244 282H216V332H160Z"
        fill={mark}
      />
      <Circle cx="282" cy="144" r="14" fill="#C78B52" />
      <Rect x="160" y="356" width="192" height="18" rx="9" fill="#78917D" />
      <Rect x="240" y="308" width="112" height="18" rx="9" fill="#C78B52" />
    </Svg>
  );
}
