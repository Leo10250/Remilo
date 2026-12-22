import type { TextStyle } from 'react-native';
import { presentation } from './atmosphere.generated';

const contained = presentation.contained;
export type ContainedType = keyof typeof contained.type;
/** Only semantic roles override Han metrics. Clock and card probes keep their measured faces. */
export function containedTextStyle(role: ContainedType, scale: number, han: boolean): TextStyle {
  const type = contained.type[role];
  const fontSize = type.size * scale;
  if (!('lineHeight' in type)) return { fontFamily: type.family, fontSize };
  return han
    ? {
        fontSize,
        fontFamily: type.family,
        lineHeight: type.hanLineHeight * scale,
        fontWeight: type.hanWeight,
        letterSpacing: 0,
      }
    : { fontSize, lineHeight: type.lineHeight * scale, fontFamily: type.family };
}
