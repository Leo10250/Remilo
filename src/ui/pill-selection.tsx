import { useLayoutEffect, useMemo, useState } from 'react';
import { Animated, Easing, Platform, View } from 'react-native';
import { contained, containedLayout, ContainedText, useContainedColors } from './contained-style';
import { useReducedMotion } from './motion';
import { shape } from './tokens';

/**
 * Move a clipped strip of contrasting labels with the fill. The real tabs stay
 * put, including their touch bounds and the labels announced by TalkBack.
 * Use this only for a single row of equal slots. Other layouts select in place.
 */
export function PillSelection({
  labels,
  index,
  width,
  pressed,
}: {
  labels: readonly string[];
  index: number;
  width: number;
  pressed: boolean;
}) {
  const colors = useContainedColors();
  const reduced = useReducedMotion();
  const slot = width / labels.length;
  const target = slot * index;
  const [x] = useState(() => new Animated.Value(target));
  const reverse = useMemo(() => Animated.multiply(x, -1), [x]);
  useLayoutEffect(() => {
    if (reduced) {
      x.setValue(target);
      return;
    }
    const move = Animated.timing(x, {
      toValue: target,
      duration: contained.motion.tabTravelMs,
      easing: Easing.bezier(0.18, 0.8, 0.25, 1),
      isInteraction: false,
      useNativeDriver: Platform.OS === 'android',
    });
    move.start();
    return () => move.stop();
  }, [x, target, reduced]);
  return (
    <Animated.View
      pointerEvents="none"
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={{
        position: 'absolute',
        left: containedLayout.tabInset,
        top: containedLayout.tabInset,
        bottom: containedLayout.tabInset,
        width: slot - 2 * containedLayout.tabInset,
        overflow: 'hidden',
        borderRadius: shape.roundAction,
        backgroundColor: pressed ? colors.primaryPressed : colors.segment,
        transform: [{ translateX: x }],
      }}
    >
      <Animated.View
        style={{
          flexDirection: 'row',
          flex: 1,
          width,
          marginLeft: -containedLayout.tabInset,
          transform: [{ translateX: reverse }],
        }}
      >
        {labels.map((label) => (
          <View key={label} style={{ width: slot, alignItems: 'center', justifyContent: 'center' }}>
            <ContainedText role="segment" style={{ color: colors.segmentInk, textAlign: 'center' }}>
              {label}
            </ContainedText>
          </View>
        ))}
      </Animated.View>
    </Animated.View>
  );
}
