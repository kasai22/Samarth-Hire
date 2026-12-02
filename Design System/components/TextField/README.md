Single-line input with a permanently visible label, optional helper and inline error.

**Consumer provides:** label, `id`, value, input mode (`numeric` for phone, OTP, salary), helper text, error message, required flag, optional prefix (`+91`, `₹`).

**Figma build:** Component Set `TextField` · Variants `State=Default|Hover|Focus|Filled|Error|Disabled`, `Prefix=None|Text` · vertical Auto Layout, gap `space-2`: Label (`label`) → Field (height `touch-min`, padding H `space-4`, 1px `border-strong`, radius `radius-md`) → Helper/Error (`caption` / 13px).

**Rules:**
- Label above the field, always. Placeholder only shows a format hint (“As on your ID”).
- Validate on blur, clear the error the moment input becomes valid. Error border is 2px `danger` plus icon + text (no colour-only signal).
- Error copy says what to do: “Enter a 10-digit mobile number.” — never “Invalid input”.
- Telugu labels use `te-label`; field height stays `touch-min`, so allow the label to wrap to 2 lines.
- Required = `*` in `danger` and `aria-required`; mark optional fields “(optional)” instead when most fields are required.

**v2 additions:** success state (`data-state="success"` + `sm-field__success`), suffix group (`sm-input-group--suffix`), trailing icon button (show password), Textarea (`sm-textarea`) with optional label tag and character counter (`sm-field__count`).
