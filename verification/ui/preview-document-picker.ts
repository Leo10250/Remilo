import type { DocumentPickerResult } from 'expo-document-picker';

const fixture =
  typeof window === 'undefined'
    ? null
    : new URLSearchParams(window.location.search).get('reviewBackup');

let picks = 0;
/** Synthetic document selection for the opt-in web review only. */
export async function getDocumentAsync(): Promise<DocumentPickerResult> {
  const which = fixture === 'replacement' ? ++picks : 0;
  if (fixture === 'cancel') return { canceled: true, assets: null };
  return {
    canceled: false,
    assets: [
      {
        name:
          which === 1
            ? 'Remilo-2026-December-private-reminders-and-history-A.remilo'
            : which === 2
              ? 'Remilo-2026-December-private-reminders-and-history-B.remilo'
              : which === 3
                ? 'C.remilo'
                : 'remilo-backup.zip',
        uri:
          fixture === 'invalid' || which === 2
            ? 'memory://backup/invalid'
            : which === 3
              ? 'memory://backup/replacement'
              : 'memory://backup/remilo-backup.zip',
        mimeType: 'application/zip',
        lastModified: 0,
      },
    ],
  };
}
