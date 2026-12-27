import { useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { TextInput, View, useWindowDimensions } from 'react-native';
import type { RoutineExercise } from '../../modules/remilo-alarm/src/RemiloAlarm.types';
import {
  applyTargetFields,
  exerciseTargetText,
  numericTargetInput,
  targetFieldErrors,
  targetFields,
  type ExerciseTargetFields,
} from '../domain/exercise-target';
import { useTranslation } from '../localization/react';
import {
  ActionFeedback,
  Button,
  CheckRow,
  ConnectedGroup,
  Copy,
  Disclosure,
  Field,
  singleLineFieldMetrics,
} from './components';
import { useAppearanceConfirmation } from './confirmation';
import { SegmentPicker } from './segment-picker';
import { useFontScaleOverride } from './theme';

export type ExerciseFormHandle = {
  validate: () => RoutineExercise | undefined;
  dirty: () => boolean;
};
export function ExerciseTargetFieldsView({
  exercise,
  general,
  onChange,
  disabled,
  formRef,
  onDirtyChange,
}: {
  exercise: RoutineExercise;
  general: boolean;
  onChange: (patch: Partial<RoutineExercise>) => void;
  disabled: boolean;
  formRef?: Ref<ExerciseFormHandle>;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const t = useTranslation(),
    confirm = useAppearanceConfirmation(),
    { width, fontScale } = useWindowDimensions(),
    scale = useFontScaleOverride();
  const [original] = useState(() => targetFields(exercise, general)),
    [fields, setFields] = useState(original);
  const [attempted, setAttempted] = useState(false),
    [touched, setTouched] = useState<string[]>([]);
  const refs = useRef<Partial<Record<keyof ExerciseTargetFields, TextInput | null>>>({});
  const stacked = Math.max(scale, fontScale) > 1.2 || width < 360;
  const errors = targetFieldErrors(fields),
    dirty = JSON.stringify(fields) !== JSON.stringify(original);
  const message = (key: keyof ExerciseTargetFields) =>
    (attempted || touched.includes(key)) && errors[key]
      ? t(
          errors[key] === 'integer'
            ? 'exercise_integer_error'
            : errors[key] === 'range'
              ? 'exercise_range_error'
              : errors[key] === 'side'
                ? 'exercise_side_error'
                : errors[key] === 'length'
                  ? 'exercise_length_error'
                  : 'exercise_number_error',
        )
      : undefined;
  const update = (patch: Partial<ExerciseTargetFields>) => {
    const next = { ...fields, ...patch };
    setFields(next);
    onDirtyChange?.(JSON.stringify(next) !== JSON.stringify(original));
    if (!Object.keys(targetFieldErrors(next)).length) {
      const value = applyTargetFields(exercise, next, original);
      onChange({ target: value.target, exerciseTarget: value.exerciseTarget });
    }
  };
  useImperativeHandle(formRef, () => ({
    dirty: () => dirty,
    validate: () => {
      setAttempted(true);
      const first = Object.keys(errors)[0] as keyof ExerciseTargetFields | undefined;
      if (first) {
        refs.current[first === 'eachSide' ? 'reps' : first]?.focus();
        return;
      }
      return applyTargetFields(exercise, fields, original);
    },
  }));
  const switchMode = () => {
    const next = fields.mode === 'Text' ? 'Numeric' : 'Text';
    const apply = () => update({ mode: next });
    if (
      fields.mode === 'Text'
        ? !!fields.custom.trim()
        : !!exerciseTargetText(applyTargetFields(exercise, fields, original))
    )
      confirm(t('exercise_replace_target'), t('exercise_replace_target_hint'), [
        { text: t('m_19766ed6ccb2'), style: 'cancel' },
        { text: t('exercise_replace'), onPress: apply },
      ]);
    else apply();
  };
  const numeric = (
    key: 'sets' | 'reps' | 'repsMax' | 'duration' | 'weight',
    label: string,
    placeholder: string,
    units?: ReactNode,
  ) => (
    <View
      style={!stacked && (key === 'sets' || key === 'reps') ? { flex: 1, minWidth: 0 } : undefined}
    >
      <Field
        inputRef={(value) => {
          refs.current[key] = value;
        }}
        label={label}
        value={fields[key]}
        placeholder={placeholder}
        editable={!disabled}
        maxLength={32}
        keyboardType={
          key === 'sets' || key === 'reps' || key === 'repsMax' ? 'number-pad' : 'decimal-pad'
        }
        inputMode={key === 'sets' || key === 'reps' || key === 'repsMax' ? 'numeric' : 'decimal'}
        autoCorrect={false}
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        style={singleLineFieldMetrics(scale)}
        error={message(key)}
        onBlur={() => setTouched((current) => [...current, key])}
        onChangeText={(value) =>
          update({
            [key]: numericTargetInput(
              fields[key],
              value,
              key === 'sets' || key === 'reps' || key === 'repsMax',
            ),
          })
        }
      >
        {units}
      </Field>
    </View>
  );
  const value = Object.keys(errors).length
    ? undefined
    : applyTargetFields(exercise, fields, original);
  return (
    <View style={{ gap: 12 }}>
      {fields.mode === 'Text' ? (
        <>
          <Field
            inputRef={(value) => {
              refs.current.custom = value;
            }}
            label={t(general ? 'routine_step_amount' : 'exercise_custom')}
            value={fields.custom}
            maxLength={1000}
            multiline
            compactMultiline
            editable={!disabled}
            placeholder={t(general ? 'routine_step_amount_example' : 'exercise_additional_example')}
            error={message('custom')}
            onChangeText={(custom) => update({ custom })}
          />
          {!general && (
            <Button
              label={t('exercise_use_numeric')}
              variant="neutral"
              disabled={disabled}
              onPress={switchMode}
            />
          )}
        </>
      ) : (
        <>
          <Copy muted size={14}>
            {t('exercise_optional_targets')}
          </Copy>
          <View style={{ flexDirection: stacked ? 'column' : 'row', gap: 12 }}>
            {numeric('sets', t('exercise_sets'), '3')}
            {numeric('reps', t('exercise_reps'), '10')}
          </View>
          {numeric(
            'duration',
            t('exercise_time'),
            '40',
            <SegmentPicker<ExerciseTargetFields['unit']>
              label={t('exercise_unit')}
              value={fields.unit}
              disabled={disabled}
              entries={[
                { value: 'sec', label: t('exercise_seconds') },
                { value: 'min', label: t('exercise_minutes') },
                { value: 'hr', label: t('exercise_hours') },
              ]}
              onChange={(unit) => update({ unit })}
            />,
          )}
          <Disclosure
            title={t('exercise_more_targets')}
            initial={!!(fields.range || fields.eachSide || fields.weight || fields.additionalText)}
          >
            <ConnectedGroup>
              <CheckRow
                label={t('exercise_rep_range')}
                selected={fields.range}
                disabled={disabled}
                onPress={() => update({ range: !fields.range })}
              />
            </ConnectedGroup>
            {fields.range && numeric('repsMax', t('exercise_reps_max'), '12')}
            <ConnectedGroup>
              <CheckRow
                label={t('exercise_each_side')}
                selected={fields.eachSide}
                disabled={disabled}
                onPress={() => update({ eachSide: !fields.eachSide })}
              />
            </ConnectedGroup>
            {!!message('eachSide') && (
              <ActionFeedback tone="danger" message={message('eachSide')} />
            )}
            {numeric(
              'weight',
              t('exercise_weight'),
              '35',
              <SegmentPicker<ExerciseTargetFields['weightUnit']>
                label={t('exercise_weight_unit')}
                value={fields.weightUnit}
                disabled={disabled}
                entries={[
                  { value: 'kg', label: 'kg' },
                  { value: 'lb', label: 'lb' },
                ]}
                onChange={(weightUnit) => update({ weightUnit })}
              />,
            )}
            <Field
              inputRef={(value) => {
                refs.current.additionalText = value;
              }}
              label={t('exercise_additional')}
              value={fields.additionalText}
              placeholder={t('exercise_additional_example')}
              maxLength={1000}
              multiline
              compactMultiline
              editable={!disabled}
              onChangeText={(additionalText) => update({ additionalText })}
            />
            <Button
              label={t('exercise_use_custom')}
              variant="neutral"
              disabled={disabled}
              onPress={switchMode}
            />
          </Disclosure>
          <View accessibilityLiveRegion="polite">
            <Copy muted size={14}>
              {value
                ? exerciseTargetText(value) || t('exercise_no_target')
                : t('exercise_no_target')}
            </Copy>
          </View>
        </>
      )}
    </View>
  );
}
