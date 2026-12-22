// Only the explicit web fixture resolves this file. Each response supplies a civil
// field, never an instant or a command. Real draft merge/validation still run.
const answers =
  typeof window === 'undefined'
    ? []
    : (new URLSearchParams(window.location.search).get('reviewPicker')?.split(',') ?? []);
type Picker = {
  mode: 'date' | 'time';
  onNeutralButtonPress?: () => void;
  onDismiss: () => void;
  onValueChange: (event: { nativeEvent: { timestamp: number; utcOffset: number } }) => void;
};
export const DateTimePickerAndroid = {
  open({ mode, onDismiss, onNeutralButtonPress, onValueChange }: Picker) {
    const value = answers.shift();
    queueMicrotask(() => {
      if (!value || value === 'cancel') return onDismiss();
      if (value === 'changeDate' && onNeutralButtonPress) return onNeutralButtonPress();
      const timestamp = Date.parse(
        mode === 'date' ? value + 'T00:00:00Z' : '2000-01-01T' + value + ':00Z',
      );
      if (!Number.isFinite(timestamp)) return onDismiss();
      onValueChange({ nativeEvent: { timestamp, utcOffset: 0 } });
    });
  },
};
