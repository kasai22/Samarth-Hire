import { ICON_BODIES, type IconName } from '@samarth/design-tokens/icons';

/**
 * Design-system icon (DS `sm-icon`). Bodies are generated from "Design System/assets/Icons" at
 * build time (trusted, static markup), so inner HTML is safe here.
 */
export function Icon({
  name,
  size,
  label,
}: {
  name: IconName;
  size?: 'sm' | 'lg';
  label?: string;
}) {
  return (
    <svg
      className={size ? `sm-icon sm-icon--${size}` : 'sm-icon'}
      viewBox="0 0 24 24"
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
      dangerouslySetInnerHTML={{ __html: ICON_BODIES[name] }}
    />
  );
}
