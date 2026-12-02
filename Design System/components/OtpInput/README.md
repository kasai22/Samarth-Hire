Six single-digit cells for mobile OTP verification (candidate sign-in at Apply).

**Consumer provides:** length (6), masked phone number, resend countdown, error state, `autocomplete="one-time-code"` on the first cell.

**Figma build:** Component `OtpCell` (Variants `State=Empty|Focus|Filled|Error`, 48×52, radius `radius-sm`) inside Auto Layout row, gap `space-2`; meta row below with space-between.

**Behaviour:** auto-advance on digit, backspace moves back, paste fills all six; SMS auto-read on Android. Auto-submit when the 6th digit lands (show Loading on the hidden/primary CTA). Countdown is `aria-live="polite"`; “Resend OTP” becomes a ghost button at 0:00. Wrong code: all cells error + one message, keep digits so the user can correct one.

**Edge cases:** expired OTP (“That code has expired. We’ve sent a new one.”), rate-limited (“Too many tries. Try again in 10 minutes.”), changed number (link to edit number above the cells).
