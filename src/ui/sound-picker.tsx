import { useQuery } from '@tanstack/react-query';
import { systemSoundChoices } from '../domain/settings-presentation';
import { useLocale, useLocalizedState, useTranslation } from '../localization/react';
import { t } from '../localization';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, View, useWindowDimensions } from 'react-native';
import type {
  AlarmSound as Sound,
  PhoneAlarmSound,
  SoundPreviewSnapshot,
} from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import {
  Button,
  Choice,
  ConnectedGroup,
  Copy,
  IconButton,
  SettingRow,
  Sheet,
  Status,
} from './components';
import { useRevealInput } from './form-viewport';
import { engine, nativeAvailable } from './native';
import { SegmentPicker } from './segment-picker';
import { useFontScaleOverride } from './theme';
import { space, typography } from './tokens';

type Preview = SoundPreviewSnapshot;
type Source = 'remilo' | 'system';
type Bundled = Exclude<Sound, 'system' | PhoneAlarmSound['id']>;
const bundledLabels = {
  shuffle: () => t('sound_shuffle'),
  remilo: () => 'Remilo',
  daybreak: () => t('sound_daybreak'),
  bamboo: () => t('sound_bamboo'),
  crystal: () => t('sound_crystal'),
  beacon: () => t('sound_beacon'),
} satisfies Record<Bundled, () => string>;
const bundled = Object.keys(bundledLabels) as Bundled[];

function isPhoneTone(sound: Sound): sound is PhoneAlarmSound['id'] {
  return sound.startsWith('android:');
}

function usePhoneTones(enabled: boolean) {
  const locale = useLocale();
  return useQuery({
    queryKey: ['system-alarm-sounds', locale],
    queryFn: async () => {
      const tones = await engine().getPhoneAlarmSounds();
      return tones && systemSoundChoices(tones, locale);
    },
    enabled: nativeAvailable && enabled,
    staleTime: (query) => (query.state.data ? 60_000 : 0),
    retry: false,
  });
}

function label(sound: Sound, tones: PhoneAlarmSound[] | null | undefined) {
  if (sound === 'system') return t('m_6a05d9e751b1');
  if (!isPhoneTone(sound)) return bundledLabels[sound]();
  return (
    tones?.find((tone) => tone.id === sound)?.title ??
    t(tones ? 'sound_system_missing' : 'sound_system')
  );
}

export function useSoundLabel(sound: Sound = 'remilo') {
  const tones = usePhoneTones(isPhoneTone(sound));
  return label(sound, tones.data);
}

function reasonMessage(reason?: string) {
  return (
    (
      {
        AlarmActive: t('m_18a398f277d0'),
        SyntheticPreview: t('m_be80fceafe68'),
        Background: t('m_5de1e088be7c'),
        Interrupted: t('m_4fe300e920d5'),
        Replaced: t('m_42cb54a05be4'),
        Failed: t('m_9b18a4fe3f26'),
        TimedOut: t('m_5248d26f7160'),
        Stopped: t('m_b8e649eb36e4'),
      } as Record<string, string>
    )[reason ?? ''] ?? t('m_abb6151f1947')
  );
}

function isFallback(preview: Preview | null) {
  return (
    preview?.state === 'Playing' &&
    preview.sound !== 'shuffle' &&
    !!preview.actualSound &&
    preview.actualSound !== preview.sound
  );
}

function previewMessage(preview: Preview | null, tones: PhoneAlarmSound[] | null | undefined) {
  if (!preview) return '';
  switch (preview.state) {
    case 'Starting':
      return t('m_cf1643777ec3');
    case 'Playing':
      return isFallback(preview)
        ? t('m_c9d0e41b38a5')
        : t('m_94a0f98c0984', { sound: label(preview.actualSound ?? preview.sound, tones) });
    case 'Interrupted':
      return reasonMessage(preview.reason ?? 'Interrupted');
    case 'Ended':
      return reasonMessage(preview.reason ?? 'TimedOut');
    case 'Failed':
      return reasonMessage(preview.reason);
  }
}

function useSoundPreview(visible: boolean) {
  const [preview, setPreview] = useState<Preview | null>(null),
    [error, setError] = useLocalizedState(''),
    [stopping, setStopping] = useState(false);
  const request = useRef<string | null>(null),
    live = useRef(false);
  const stop = async () => {
    const id = request.current;
    if (!id) return;
    setStopping(true);
    setError('');
    try {
      const result = await engine().stopSoundPreview(id);
      if (live.current && request.current === id && result?.requestId === id) setPreview(result);
    } catch {
      if (live.current && request.current === id) setError(t('m_a8195dbb6865'));
    } finally {
      if (live.current && request.current === id) setStopping(false);
    }
  };
  useEffect(() => {
    if (!visible || !nativeAvailable) return;
    live.current = true;
    let revision = 0;
    const listener = engine().addListener('onSoundPreviewState', (value) => {
      revision++;
      if (live.current && value.requestId === request.current) setPreview(value as Preview);
    });
    const ticket = revision;
    void engine()
      .getSoundPreview()
      .then((value) => {
        if (live.current && revision === ticket && value?.requestId === request.current)
          setPreview(value as Preview);
      })
      .catch(() => {
        if (live.current) setError(t('m_f97c2f09ab98'));
      });
    const background = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && request.current)
        void engine()
          .stopSoundPreview(request.current)
          .catch(() => {});
    });
    return () => {
      live.current = false;
      listener.remove();
      background.remove();
      if (request.current)
        void engine()
          .stopSoundPreview(request.current)
          .catch(() => {});
    };
  }, [visible, setError]);
  const play = async (sound: Sound) => {
    const id = engine().createOperationId();
    request.current = id;
    setError('');
    setStopping(false);
    setPreview({ requestId: id, sound, state: 'Starting' });
    try {
      const result = await engine().previewSound(sound, id);
      if (live.current && request.current === id)
        setPreview((old) =>
          old?.requestId === id && old.state === 'Starting' ? (result as Preview) : old,
        );
    } catch (failure) {
      if (live.current && request.current === id)
        setPreview({
          requestId: id,
          sound,
          state: 'Failed',
          reason: failure instanceof Error ? failure.message : undefined,
        });
    }
  };
  const reset = () => {
    request.current = null;
    setPreview(null);
    setError('');
    setStopping(false);
  };
  return { preview, error, stopping, play, stop, reset };
}

/** Keep feedback in the tapped row when a pinned footer would crowd out the choices. */
function InlinePreview({ children, revealKey }: { children: ReactNode; revealKey?: string }) {
  const ref = useRef<View>(null);
  const reveal = useRevealInput();
  useEffect(() => {
    if (!revealKey) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        ref.current?.measureInWindow((_x, top, _width, height) => {
          if (ref.current && height > 0) reveal(top, top + height);
        });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal, revealKey]);
  return (
    <View
      ref={ref}
      collapsable={false}
      style={{ paddingHorizontal: space.md, paddingBottom: space.sm }}
    >
      {children}
    </View>
  );
}

/** Selection changes the caller's draft/default; preview never commits a selection. */
export function SoundPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: Sound;
  onChange: (sound: Sound) => void;
  disabled?: boolean;
}) {
  'use no memo';
  const t = useTranslation();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<Source>('remilo');
  const catalog = usePhoneTones(open || isPhoneTone(value));
  const tones = catalog.data;
  const onSystem = source === 'system';
  const missing = isPhoneTone(value) && !!tones && !tones.some((tone) => tone.id === value);
  const sounds = onSystem
    ? [
        { id: 'system' as const, title: t('m_6a05d9e751b1') },
        ...[...(tones ?? [])].sort((a, b) => Number(b.id === value) - Number(a.id === value)),
      ]
    : bundled.map((id) => ({ id, title: bundledLabels[id]() }));
  const { height, fontScale } = useWindowDimensions();
  const scale = Math.max(fontScale, useFontScaleOverride());
  const pinStatus = height >= 580 && scale < 1.6;
  const [hintHeight, setHintHeight] = useState(0);
  const trigger = useRef<View>(null);
  const playback = useSoundPreview(open);
  const playing = !!playback.preview && ['Starting', 'Playing'].includes(playback.preview.state);
  const close = () => {
    void playback.stop();
    setOpen(false);
  };
  const preview = playback.preview;
  const message =
    playback.error || (playback.stopping ? t('m_c0f07d1b133a') : previewMessage(preview, tones));
  const hint = (
    <View onLayout={(event) => setHintHeight(event.nativeEvent.layout.height)}>
      <Copy muted size={typography.supporting}>
        {t('m_522cc5477bfb')}
      </Copy>
    </View>
  );
  const feedback = (
    <View
      accessibilityLiveRegion="polite"
      accessible={!!message}
      accessibilityLabel={message || undefined}
      style={{ minHeight: pinStatus && message ? hintHeight : undefined, justifyContent: 'center' }}
    >
      {message ? (
        <Status
          firstLine
          label={message}
          tone={
            playback.error || preview?.state === 'Failed'
              ? 'danger'
              : isFallback(preview) || preview?.state === 'Interrupted'
                ? 'warning'
                : 'muted'
          }
        />
      ) : (
        hint
      )}
    </View>
  );
  return (
    <>
      <SettingRow
        intent="picker"
        label={t('m_46124e023603')}
        icon="volume_up"
        value={label(value, tones)}
        disabled={disabled}
        buttonRef={trigger}
        onPress={() => {
          playback.reset();
          setSource(value === 'system' || isPhoneTone(value) ? 'system' : 'remilo');
          setOpen(true);
        }}
      />
      <Sheet
        purpose="picker"
        title={t('m_0fb95a89117b')}
        visible={open}
        returnFocusRef={trigger}
        onClose={close}
        scrollResetToken={onSystem ? 1 : 0}
        pickerTabs={
          <SegmentPicker<Source>
            label={t('sound_source')}
            entries={[
              { value: 'remilo', label: 'Remilo' },
              { value: 'system', label: t('sound_system') },
            ]}
            value={source}
            disabled={false}
            onChange={(next) => {
              if (next === source) return;
              if (playing) void playback.stop();
              playback.reset();
              setSource(next);
            }}
          />
        }
        footer={
          pinStatus && (
            <View style={{ paddingHorizontal: space.gutter, paddingVertical: space.md }}>
              {feedback}
            </View>
          )
        }
      >
        {!pinStatus && (preview ? hint : feedback)}
        {onSystem && missing && <Status tone="warning" label={t('sound_system_fallback')} />}
        <ConnectedGroup radioGroup accessibilityLabel={t('m_0fb95a89117b')}>
          {sounds.map(({ id: sound, title: name }) => {
            const active = playing && preview?.sound === sound;
            return (
              <View key={sound}>
                <Choice
                  label={name}
                  description={
                    sound === 'shuffle'
                      ? t('sound_shuffle_hint')
                      : sound === 'system'
                        ? t('sound_default_hint')
                        : undefined
                  }
                  selected={value === sound}
                  onPress={() => {
                    onChange(sound);
                    close();
                  }}
                  trailingAction={
                    <IconButton
                      icon={active ? 'stop' : 'play_arrow'}
                      emphasized={value === sound}
                      label={t(active ? 'sound_preview_stop' : 'sound_preview_play', {
                        sound:
                          active && preview.actualSound ? label(preview.actualSound, tones) : name,
                      })}
                      disabled={!nativeAvailable || playback.stopping}
                      onPress={() => void (active ? playback.stop() : playback.play(sound))}
                    />
                  }
                />
                {!pinStatus && preview?.sound === sound && (
                  <InlinePreview
                    revealKey={
                      playing || preview.state === 'Failed' || playback.error ? message : undefined
                    }
                  >
                    {feedback}
                  </InlinePreview>
                )}
              </View>
            );
          })}
        </ConnectedGroup>
        {onSystem &&
          !tones?.length &&
          (catalog.isFetching ? (
            <Copy muted>{t('m_ba3bbbe10d8b')}</Copy>
          ) : tones ? (
            <Copy muted>{t('sound_system_empty')}</Copy>
          ) : (
            <>
              <Status tone="warning" label={t('sound_system_error')} />
              <Button
                variant="outlined"
                label={t('m_942087cc2d41')}
                onPress={() => void catalog.refetch()}
              />
            </>
          ))}
      </Sheet>
    </>
  );
}
