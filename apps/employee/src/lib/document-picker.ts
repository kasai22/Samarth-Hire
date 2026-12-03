// expo-document-picker is a native module. An installed build made before it was added does not
// contain it, and importing the package there throws at load time and takes every route down with
// it (Expo Router loads all route files up front). So the CV screen asks whether the picker is
// present and loads the package only when it is used.
import { requireOptionalNativeModule } from 'expo';
import type { DocumentPickerOptions, DocumentPickerResult } from 'expo-document-picker';

export const documentPickerAvailable = requireOptionalNativeModule('ExpoDocumentPicker') != null;

export async function pickDocument(options: DocumentPickerOptions): Promise<DocumentPickerResult> {
  const picker = await import('expo-document-picker');
  return picker.getDocumentAsync(options);
}
