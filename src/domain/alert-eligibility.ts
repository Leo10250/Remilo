import type { Occurrence } from '../../modules/remilo-alarm/src/RemiloAlarm.types';

export function nextAlertTime(item: Occurrence, now = Date.now()) {
  return !item.completed &&
    !item.deleted &&
    !item.skipped &&
    item.mode !== 'None' &&
    item.deliveryState === 'Scheduled' &&
    item.nextAlertMs != null &&
    item.nextAlertMs > now
    ? item.nextAlertMs
    : null;
}
