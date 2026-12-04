// Supabase Auth error → i18n message key (pure, unit-tested). Copy never says whether an account
// exists, and never echoes provider text to the user.

/** Version of the employer terms + privacy notice accepted at registration (stored in `consents`). */
export const EMPLOYER_TERMS_VERSION = 'v1';

export interface AuthErrorLike {
  code?: string | null;
  status?: number | null;
  message?: string | null;
}

export function authErrorKey(error: AuthErrorLike): string {
  const code = error.code ?? '';
  if (error.status === 429 || code.startsWith('over_') || code === 'too_many_requests') {
    return 'errors.rate_limited';
  }
  switch (code) {
    case 'invalid_credentials':
    case 'user_not_found':
      return 'auth.errors.invalidCredentials';
    case 'email_not_confirmed':
      return 'auth.errors.emailNotConfirmed';
    case 'weak_password':
      return 'auth.errors.weakPassword';
    // Supabase refuses addresses whose domain cannot receive mail (e.g. example.com).
    case 'email_address_invalid':
      return 'validation.invalidEmail';
    case 'user_already_exists':
    case 'email_exists':
      return 'auth.errors.accountExists';
    case 'phone_exists':
      return 'auth.errors.phoneTaken';
    case 'otp_expired':
    case 'invalid_otp':
      return 'errors.otp_invalid';
    case 'sms_send_failed':
    case 'hook_timeout':
    case 'hook_payload_invalid_content_type':
      return 'auth.errors.smsUnavailable';
    case 'same_password':
      return 'auth.errors.samePassword';
    case 'mfa_verification_failed':
    case 'mfa_challenge_expired':
      return 'auth.errors.mfaInvalid';
    case 'session_not_found':
    case 'session_expired':
    case 'refresh_token_not_found':
      return 'auth.errors.linkExpired';
    case 'user_banned':
      return 'auth.errors.accountUnavailable';
    default:
      // Supabase's send-SMS hook refusal (dev) surfaces as an unexpected failure mentioning SMS.
      if (/sms/i.test(error.message ?? '')) return 'auth.errors.smsUnavailable';
      return 'errors.unknown';
  }
}
