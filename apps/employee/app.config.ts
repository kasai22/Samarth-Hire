// Dynamic layer over app.json: one variant per EAS build profile, so development, preview and
// production builds can be installed side by side on the same phone.
// APP_VARIANT is set per profile in eas.json; local `expo start` defaults to development.
import type { ConfigContext, ExpoConfig } from 'expo/config';

type Variant = 'development' | 'preview' | 'production';

const VARIANTS: Record<Variant, { nameSuffix: string; packageSuffix: string; scheme: string }> = {
  development: { nameSuffix: ' (Dev)', packageSuffix: '.dev', scheme: 'samarth-dev' },
  preview: { nameSuffix: ' (Preview)', packageSuffix: '.preview', scheme: 'samarth-preview' },
  production: { nameSuffix: '', packageSuffix: '', scheme: 'samarth' },
};

function variantFrom(value: string | undefined): Variant {
  return value === 'preview' || value === 'production' ? value : 'development';
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const variant = variantFrom(process.env.APP_VARIANT);
  const v = VARIANTS[variant];
  return {
    ...config,
    name: `${config.name ?? 'Samarth'}${v.nameSuffix}`,
    slug: config.slug ?? 'employee',
    scheme: v.scheme,
    android: {
      ...config.android,
      package: `${config.android?.package}${v.packageSuffix}`,
      // FCM for push (C-8): an EAS file environment variable holding google-services.json.
      ...(process.env.GOOGLE_SERVICES_JSON
        ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }
        : {}),
    },
    extra: { ...config.extra, appVariant: variant },
  };
};
