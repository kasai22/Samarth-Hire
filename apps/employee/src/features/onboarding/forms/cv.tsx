// Screen 12 — CV (optional, never required to unlock the marketplace). PDF/DOC/DOCX up to the
// server limit, uploaded to the private bucket with progress; view (60-second signed link), replace,
// remove, or skip.
import { CV_ALLOWED_MIME_TYPES, validateCvFile } from '@samarth/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { documentPickerAvailable, pickDocument } from '@/lib/document-picker';
import { formatBytes } from '@/lib/format';
import { PROFILE_KEY, useErrorMessage, useStepMode, useStepSave } from '@/features/onboarding/hooks';
import { StepFrame, WithProfileData, type StepData } from '@/features/onboarding/StepScreen';
import { useTheme } from '@/providers/AppProviders';
import { FieldError, ProgressBar } from '@/ui/forms';
import { Banner, Button, Icon, Text } from '@/ui/primitives';

function CvForm({ profile, reference }: StepData) {
  const t = useTranslations();
  const { color, space, radius } = useTheme();
  const message = useErrorMessage();
  const queryClient = useQueryClient();
  const save = useStepSave('cv');
  // From My Profile this screen is the CV manager: changes apply at once, the footer just closes it.
  const editing = useStepMode() === 'edit';
  const [progress, setProgress] = useState<number | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const maxMb = Math.round(reference.settings.cvMaxBytes / (1024 * 1024));

  const upload = useMutation({
    mutationFn: async (file: api.PickedFile & { extension: string }) => {
      setProgress(0);
      await api.uploadCv(file, file.extension, setProgress);
    },
    onSuccess: async (_d, file) => {
      api.track('cv_uploaded', { size_kb: Math.round(file.sizeBytes / 1024), ext: file.extension });
      await queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
    },
    onSettled: () => setProgress(null),
  });
  const remove = useMutation({
    mutationFn: (cv: api.CvFile) => api.removeCv(cv),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: PROFILE_KEY }),
  });
  const view = useMutation({ mutationFn: (cv: api.CvFile) => api.openCv(cv) });

  const pick = async () => {
    setPickError(null);
    upload.reset();
    const result = await pickDocument({
      type: [...CV_ALLOWED_MIME_TYPES],
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (result.canceled) return;
    const asset = result.assets[0]!;
    const file = { name: asset.name, mimeType: asset.mimeType ?? null, sizeBytes: asset.size ?? 0 };
    const check = validateCvFile(file, reference.settings.cvMaxBytes);
    if (!check.ok) {
      setPickError(t(check.error, { max: maxMb }));
      return;
    }
    const mime =
      asset.mimeType ??
      (check.extension === 'pdf'
        ? 'application/pdf'
        : check.extension === 'doc'
          ? 'application/msword'
          : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    upload.mutate({
      uri: asset.uri,
      name: asset.name,
      mimeType: mime,
      sizeBytes: file.sizeBytes,
      extension: check.extension,
    });
  };

  const cv = profile.cv;
  const busy = upload.isPending || remove.isPending;
  const error =
    pickError ??
    (upload.error ? message(upload.error) : remove.error ? message(remove.error) : null);

  return (
    <StepFrame
      step="cv"
      error={save.error ? message(save.error) : view.error ? message(view.error) : null}
      footer={
        editing ? (
          <Button
            label={t('common.actions.close')}
            variant="secondary"
            disabled={busy}
            testID="continue"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
          />
        ) : (
          <Button
            label={cv ? t('common.actions.continue') : t('onboarding.cv.skip')}
            variant={cv ? 'primary' : 'secondary'}
            disabled={busy}
            loading={save.isPending}
            testID="continue"
            onPress={() => save.mutate(async () => undefined)}
          />
        )
      }
    >
      <Banner
        tone="info"
        icon="lock"
        title={t('onboarding.cv.private')}
        body={t('onboarding.cv.optional')}
      />
      {cv ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space[3],
            padding: space[4],
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: color.border,
            backgroundColor: color.surface,
          }}
        >
          <Icon name="file" color={color.brandGreen} />
          <View style={{ flex: 1 }}>
            <Text variant="label" numberOfLines={1}>
              {cv.original_name}
            </Text>
            <Text variant="caption" tone="inkMuted">
              {formatBytes(cv.size_bytes)}
            </Text>
          </View>
        </View>
      ) : null}
      {progress != null ? (
        <ProgressBar value={progress} label={t('onboarding.cv.uploading')} />
      ) : cv ? (
        <View style={{ gap: space[2] }}>
          <Button
            variant="secondary"
            icon="download"
            label={t('onboarding.cv.view')}
            loading={view.isPending}
            onPress={() => view.mutate(cv)}
          />
          <Button
            variant="secondary"
            icon="upload"
            label={t('onboarding.cv.replace')}
            disabled={busy || !documentPickerAvailable}
            onPress={() => void pick()}
          />
          <Button
            variant="danger"
            icon="trash"
            label={t('onboarding.cv.remove')}
            loading={remove.isPending}
            onPress={() => remove.mutate(cv)}
          />
          <Text variant="caption" tone="inkMuted">
            {t('onboarding.cv.removeNote')}
          </Text>
        </View>
      ) : (
        <View
          style={{
            alignItems: 'center',
            gap: space[3],
            padding: space[6],
            borderRadius: radius.lg,
            borderWidth: 2,
            borderStyle: 'dashed',
            borderColor: error ? color.danger : color.borderStrong,
            backgroundColor: color.surface,
          }}
        >
          <Icon name="upload" size={32} color={color.brandGreen} />
          <Text variant="body" style={{ textAlign: 'center' }}>
            {t('onboarding.cv.dropzone', { max: maxMb })}
          </Text>
          {documentPickerAvailable ? (
            <Button
              icon="upload"
              label={t('onboarding.cv.choose')}
              onPress={() => void pick()}
              testID="choose-cv"
            />
          ) : (
            <Text variant="bodySm" tone="inkMuted" style={{ textAlign: 'center' }}>
              {t('onboarding.cv.updateRequired')}
            </Text>
          )}
        </View>
      )}
      <FieldError message={error} />
    </StepFrame>
  );
}

export default function CvStep() {
  return <WithProfileData>{(d) => <CvForm {...d} />}</WithProfileData>;
}
