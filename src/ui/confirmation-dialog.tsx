import { useEffect, useRef, useSyncExternalStore, type Ref } from 'react';
import {
  AccessibilityInfo,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocale, useTranslation } from '../localization/react';
import { contained, ContainedText } from './contained-style';
import { Button, Copy } from './components';
import { confirmationActions, confirmations, type ConfirmationContent } from './confirmation-state';
import { restoreControlFocus } from './route-focus';
import { useReducedMotion } from './motion';
import { usePullToDismiss } from './sheet-surface';
import { PresentationProvider, useAppearanceHold, useFoundationStyle, useTheme } from './theme';
import { shape, space } from './tokens';

/** Shared content is also rendered by the isolated fixture; every control is a production Button. */
export function ConfirmationCard({
  content,
  onChoose,
  headingRef,
  dismiss,
  reduced,
}: {
  content: ConfirmationContent;
  onChoose: (index: number) => void;
  headingRef?: Ref<Text>;
  dismiss?: () => void;
  reduced: boolean;
}) {
  'use no memo';
  useLocale();
  const colors = useTheme();
  const ordered = confirmationActions(content.buttons);
  const { drag, motion } = usePullToDismiss(dismiss, reduced);
  return (
    <Animated.View
      accessibilityViewIsModal
      style={[
        {
          width: '100%',
          maxWidth: 344,
          flexShrink: 1,
          borderRadius: shape.sheet,
          backgroundColor: colors.surface,
          overflow: 'hidden',
        },
        motion,
      ]}
    >
      <ScrollView
        style={{ flexShrink: 1 }}
        contentContainerStyle={{
          paddingHorizontal: space.lg,
          paddingBottom: space.lg,
          gap: space.md,
        }}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        <GestureDetector gesture={drag}>
          <View style={{ paddingTop: space.lg }}>
            <ContainedText
              role="sheet"
              ref={headingRef}
              accessible
              accessibilityRole="header"
              style={{ color: colors.ink }}
            >
              {content.title}
            </ContainedText>
          </View>
        </GestureDetector>
        {!!content.message && <Copy muted>{content.message}</Copy>}
        <View style={{ gap: space.sm, marginTop: space.md }}>
          {ordered.map(({ button, index, variant }) => (
            <Button
              key={index}
              label={button.text ?? ''}
              variant={variant}
              onPress={() => onChoose(index)}
            />
          ))}
        </View>
      </ScrollView>
    </Animated.View>
  );
}

export function ConfirmationHost() {
  'use no memo';
  useLocale();
  const entry = useSyncExternalStore(
    confirmations.subscribe,
    confirmations.getSnapshot,
    confirmations.getSnapshot,
  );
  useAppearanceHold(!!entry);
  useEffect(() => {
    if (entry) return;
    const restore = confirmations.restoreTarget();
    if (!restore?.target) return;
    // Modal removal is committed before returning keyboard/TalkBack focus. A newer
    // confirmation invalidates this callback even if it opened and closed in one frame.
    let second: number | undefined;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const target = restore.target;
        if (target && confirmations.canRestore(restore.id)) restoreControlFocus(target as View);
      });
    });
    return () => {
      cancelAnimationFrame(first);
      if (second != null) cancelAnimationFrame(second);
    };
  }, [entry]);
  if (!entry) return null;
  return (
    <ConfirmationDialog
      content={confirmations.content(entry)}
      dismiss={() => confirmations.dismiss(entry.id)}
      onChoose={(index) => confirmations.choose(entry.id, index)}
    />
  );
}

export function ConfirmationDialog({
  content,
  dismiss,
  onChoose,
}: {
  content: ConfirmationContent;
  dismiss: () => void;
  onChoose: (index: number) => void;
}) {
  const t = useTranslation();
  const cancelable = content.options?.cancelable !== false;
  const inherited = useTheme(),
    foundation = useFoundationStyle(),
    colors = foundation?.colors ?? inherited;
  const reduced = useReducedMotion(),
    insets = useSafeAreaInsets(),
    heading = useRef<Text>(null);
  return (
    <PresentationProvider colors={colors}>
      <Modal
        transparent
        visible
        animationType={reduced ? 'none' : 'fade'}
        onRequestClose={dismiss}
        onShow={() => {
          if (Platform.OS === 'android' && heading.current)
            AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus');
        }}
      >
        <GestureHandlerRootView
          style={{
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: space.gutter,
            paddingTop: Math.max(insets.top, space.gutter),
            paddingBottom: Math.max(insets.bottom, space.gutter),
          }}
        >
          <Pressable
            disabled={!cancelable}
            accessible={false}
            importantForAccessibility="no"
            onPress={dismiss}
            accessibilityLabel={t('m_48845bff334a')}
            style={[StyleSheet.absoluteFill, { backgroundColor: contained.scrim }]}
          />
          <ConfirmationCard
            content={content}
            headingRef={heading}
            onChoose={onChoose}
            dismiss={cancelable ? dismiss : undefined}
            reduced={reduced}
          />
        </GestureHandlerRootView>
      </Modal>
    </PresentationProvider>
  );
}
