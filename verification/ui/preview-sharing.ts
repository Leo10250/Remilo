// Synthetic share outcomes; this fixture never opens a share sheet or sends a file.
const reviewShare =
  typeof window === 'undefined'
    ? null
    : new URLSearchParams(window.location.search).get('reviewShare');
let attempts = 0;
export async function isAvailableAsync() {
  return reviewShare === 'failed-once' || reviewShare === 'available' || reviewShare === 'pending';
}
export async function shareAsync() {
  if (reviewShare === 'pending') return new Promise<void>(() => {});
  if (reviewShare === 'failed-once' && attempts++ === 0)
    throw new Error('Synthetic preview: share sheet unavailable.');
}
