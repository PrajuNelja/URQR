import type { SVGProps } from 'react';

export const URQR_ICON_TONES = {
  primary: 'var(--urqr-primary, #8B5E3C)',
  primaryDark: 'var(--urqr-primary-dark, #5C3D26)',
  text: 'var(--urqr-text, #3B2A1E)',
  textSecondary: 'var(--urqr-text-secondary, #7A6A5A)',
  success: 'var(--urqr-success, #3F6B3A)',
  warning: 'var(--urqr-warning, #B45309)',
  error: 'var(--urqr-error, #B91C1C)',
  disabled: 'var(--urqr-disabled-text, #8E7F6C)',
  onPrimary: 'var(--urqr-on-primary, #FFFFFF)',
} as const;

export type UrqrIconTone = keyof typeof URQR_ICON_TONES | 'inherit';

export interface UrqrIconProps extends Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> {
  size?: number | string;
  strokeWidth?: number | string;
  /** Defaults to 'inherit' (currentColor), or pass any URQR THEME semantic token. */
  tone?: UrqrIconTone;
}
