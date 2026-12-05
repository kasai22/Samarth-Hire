// Design-system form controls for Android, re-implemented from the DS specs (never restyled):
// TextField, ChoiceGroup (Radio ChoiceCard), ChipGroup (FilterChip, multi-select), Checkbox,
// SelectField + searchable BottomSheet list, Stepper, ProgressBar, OtpInput and SwitchRow.
// Specs: "Design System/components/<Name>/README.md".
import { useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  Switch,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type TextInputProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { useLocale, useTheme } from '@/providers/AppProviders';
import { textStyle } from '@/theme/theme';
import { Button, Icon, Text } from '@/ui/primitives';

/** Label row: "*" in danger for required fields, "(optional)" otherwise when asked. */
function FieldLabel({
  label,
  required,
  optional,
  nativeID,
}: {
  label: string;
  required?: boolean;
  optional?: boolean;
  nativeID?: string;
}) {
  const t = useTranslations('forms');
  return (
    <Text variant="label" nativeID={nativeID}>
      {label}
      {required ? (
        <Text variant="label" tone="danger">
          {' *'}
        </Text>
      ) : null}
      {optional ? <Text variant="bodySm" tone="inkMuted">{` (${t('optional')})`}</Text> : null}
    </Text>
  );
}

/** Error text with an icon (never colour alone). `message` is already translated. */
export function FieldError({ message }: { message?: string | null }) {
  const { color, space } = useTheme();
  if (!message) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', gap: space[1], alignItems: 'center' }}
    >
      <Icon name="alert-triangle" size={16} color={color.danger} />
      <Text variant="bodySm" tone="danger" style={{ flex: 1 }}>
        {message}
      </Text>
    </View>
  );
}

export function TextField({
  label,
  value,
  onChangeText,
  error,
  helper,
  required,
  optional,
  prefix,
  keyboardType,
  maxLength,
  placeholder,
  testID,
  autoComplete,
  autoCapitalize,
  onBlur,
  multiline,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  error?: string | null;
  helper?: string;
  required?: boolean;
  optional?: boolean;
  prefix?: string;
  keyboardType?: KeyboardTypeOptions;
  maxLength?: number;
  placeholder?: string;
  testID?: string;
  autoComplete?: TextInputProps['autoComplete'];
  autoCapitalize?: TextInputProps['autoCapitalize'];
  onBlur?: () => void;
  /** A few lines of free text (e.g. a reason); grows from three lines. */
  multiline?: boolean;
}) {
  const { color, space, radius, size } = useTheme();
  const { locale } = useLocale();
  const [focused, setFocused] = useState(false);
  const borderColor = error ? color.danger : focused ? color.brandGreen : color.borderStrong;
  return (
    <View style={{ gap: space[2] }}>
      <FieldLabel label={label} required={required} optional={optional} />
      <View
        style={{
          minHeight: size.touchMin,
          flexDirection: 'row',
          alignItems: 'center',
          borderWidth: error || focused ? 2 : 1,
          borderColor,
          borderRadius: radius.md,
          backgroundColor: color.surface,
          paddingHorizontal: space[4],
          gap: space[2],
        }}
      >
        {prefix ? (
          <Text variant="body" tone="inkMuted" importantForAccessibility="no">
            {prefix}
          </Text>
        ) : null}
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={helper}
          aria-invalid={!!error}
          testID={testID}
          value={value}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          keyboardType={keyboardType}
          maxLength={maxLength}
          placeholder={placeholder}
          placeholderTextColor={color.inkSubtle}
          autoComplete={autoComplete}
          autoCapitalize={autoCapitalize}
          multiline={multiline}
          numberOfLines={multiline ? 3 : undefined}
          textAlignVertical={multiline ? 'top' : undefined}
          style={[
            textStyle('body', locale),
            {
              flex: 1,
              color: color.ink,
              paddingVertical: space[2],
              minHeight: multiline ? 88 : undefined,
            },
          ]}
        />
      </View>
      {error ? (
        <FieldError message={error} />
      ) : helper ? (
        <Text variant="bodySm" tone="inkMuted">
          {helper}
        </Text>
      ) : null}
    </View>
  );
}

export type ChoiceOption<V extends string> = { value: V; label: string; description?: string };

/** Radio group drawn as ChoiceCards: selected = 2px brand-green border on green-050. */
export function ChoiceGroup<V extends string>({
  label,
  options,
  value,
  onChange,
  error,
  required,
  optional,
}: {
  label?: string;
  options: ChoiceOption<V>[];
  value: V | null;
  onChange: (v: V) => void;
  error?: string | null;
  required?: boolean;
  optional?: boolean;
}) {
  const { color, space, radius, size } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: space[2] }}>
      {label ? <FieldLabel label={label} required={required} optional={optional} /> : null}
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={o.description ? `${o.label}. ${o.description}` : o.label}
            onPress={() => onChange(o.value)}
            style={{
              minHeight: size.touchMin,
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[3],
              paddingVertical: space[3],
              paddingHorizontal: space[4],
              borderRadius: radius.md,
              borderWidth: selected ? 2 : 1,
              borderColor: selected ? color.brandGreen : error ? color.danger : color.border,
              backgroundColor: selected ? color.green050 : color.surface,
            }}
          >
            <View
              style={{
                width: 22,
                height: 22,
                borderRadius: 11,
                borderWidth: 2,
                borderColor: selected ? color.brandGreen : color.borderStrong,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {selected ? (
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: color.brandGreen,
                  }}
                />
              ) : null}
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="body" weight={selected ? 600 : 400}>
                {o.label}
              </Text>
              {o.description ? (
                <Text variant="bodySm" tone="inkMuted">
                  {o.description}
                </Text>
              ) : null}
            </View>
          </Pressable>
        );
      })}
      <FieldError message={error} />
    </View>
  );
}

/** Multi-select chips (FilterChip anatomy): selected = green-100 fill + check icon + bold label. */
export function ChipGroup({
  label,
  options,
  values,
  onChange,
  max,
  error,
  required,
  optional,
  helper,
  single,
}: {
  label: string;
  options: { value: string; label: string }[];
  values: string[];
  onChange: (v: string[]) => void;
  max?: number;
  error?: string | null;
  required?: boolean;
  optional?: boolean;
  helper?: string;
  /** Radio chips: exactly one value, tapping another replaces it. */
  single?: boolean;
}) {
  const { color, space, radius } = useTheme();
  const toggle = (v: string) => {
    if (single) onChange([v]);
    else if (values.includes(v)) onChange(values.filter((x) => x !== v));
    else if (!max || values.length < max) onChange([...values, v]);
  };
  return (
    <View style={{ gap: space[2] }}>
      <FieldLabel label={label} required={required} optional={optional} />
      {helper ? (
        <Text variant="bodySm" tone="inkMuted">
          {helper}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {options.map((o) => {
          const selected = values.includes(o.value);
          const blocked = !selected && !!max && values.length >= max;
          return (
            <Pressable
              key={o.value}
              accessibilityRole={single ? 'radio' : 'checkbox'}
              accessibilityState={{ checked: selected, disabled: blocked }}
              accessibilityLabel={o.label}
              disabled={blocked}
              onPress={() => toggle(o.value)}
              // 40dp chip, 48dp touch target (Android / WCAG 2.5.8).
              hitSlop={{ top: 4, bottom: 4 }}
              style={{
                minHeight: 40,
                flexDirection: 'row',
                alignItems: 'center',
                gap: space[1],
                paddingHorizontal: space[3],
                borderRadius: radius.pill,
                borderWidth: 1,
                borderColor: selected ? color.brandGreen : color.border,
                backgroundColor: selected ? color.green100 : color.surface,
                opacity: blocked ? 0.5 : 1,
              }}
            >
              {selected ? <Icon name="check" size={16} color={color.brandGreen} /> : null}
              <Text
                variant="bodySm"
                weight={selected ? 700 : 500}
                style={{ color: selected ? color.brandGreen : color.ink }}
              >
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <FieldError message={error} />
    </View>
  );
}

/** Single checkbox row (whole row is the tap target). */
export function Checkbox({
  label,
  checked,
  onChange,
  error,
  testID,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  error?: string | null;
  testID?: string;
}) {
  const { color, space, radius, size } = useTheme();
  return (
    <View style={{ gap: space[1] }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={label}
        testID={testID}
        onPress={() => onChange(!checked)}
        style={{
          minHeight: size.touchMin,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[3],
        }}
      >
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: radius.sm,
            borderWidth: 2,
            borderColor: error ? color.danger : checked ? color.brandGreen : color.borderStrong,
            backgroundColor: checked ? color.brandGreen : color.surface,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {checked ? <Icon name="check" size={16} color={color.onBrand} /> : null}
        </View>
        <Text variant="body" style={{ flex: 1 }}>
          {label}
        </Text>
      </Pressable>
      <FieldError message={error} />
    </View>
  );
}

/** Read-only value shown in the field box (e.g. state and district while only Vizag is live). */
export function ReadOnlyField({ label, value }: { label: string; value: string }) {
  const { color, space, radius, size } = useTheme();
  return (
    <View style={{ gap: space[2] }} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text variant="label">{label}</Text>
      <View
        style={{
          minHeight: size.touchMin,
          justifyContent: 'center',
          paddingHorizontal: space[4],
          borderRadius: radius.md,
          backgroundColor: color.surfaceSunken,
          borderWidth: 1,
          borderColor: color.border,
        }}
      >
        <Text variant="body" tone="inkMuted">
          {value}
        </Text>
      </View>
    </View>
  );
}

/**
 * Select: a field that opens a searchable list in a BottomSheet (DS: over ~15 options use a
 * searchable sheet). Single (`value`) or multiple (`values`, with `max`).
 */
export function SelectField({
  label,
  placeholder,
  options,
  value,
  values,
  onChange,
  onChangeMany,
  max,
  error,
  required,
  optional,
  searchable = true,
  testID,
}: {
  label: string;
  placeholder: string;
  options: { value: string; label: string; hint?: string }[];
  value?: string | null;
  values?: string[];
  onChange?: (v: string) => void;
  onChangeMany?: (v: string[]) => void;
  max?: number;
  error?: string | null;
  required?: boolean;
  optional?: boolean;
  searchable?: boolean;
  testID?: string;
}) {
  const { color, space, radius, size } = useTheme();
  const [open, setOpen] = useState(false);
  const multi = !!onChangeMany;
  const shown = multi
    ? options
        .filter((o) => values?.includes(o.value))
        .map((o) => o.label)
        .join(', ')
    : options.find((o) => o.value === value)?.label;
  return (
    <View style={{ gap: space[2] }}>
      <FieldLabel label={label} required={required} optional={optional} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown || placeholder}`}
        accessibilityHint={placeholder}
        testID={testID}
        onPress={() => setOpen(true)}
        style={{
          minHeight: size.touchMin,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: space[4],
          gap: space[2],
          borderRadius: radius.md,
          borderWidth: error ? 2 : 1,
          borderColor: error ? color.danger : color.borderStrong,
          backgroundColor: color.surface,
        }}
      >
        <Text
          variant="body"
          tone={shown ? 'ink' : 'inkSubtle'}
          style={{ flex: 1 }}
          numberOfLines={2}
        >
          {shown || placeholder}
        </Text>
        <Icon name="chevron-down" size={20} color={color.inkMuted} />
      </Pressable>
      <FieldError message={error} />
      <OptionSheet
        visible={open}
        title={label}
        options={options}
        selected={multi ? (values ?? []) : value ? [value] : []}
        multi={multi}
        max={max}
        searchable={searchable && options.length > 8}
        onClose={() => setOpen(false)}
        onPick={(v) => {
          if (multi) {
            const cur = values ?? [];
            if (cur.includes(v)) onChangeMany!(cur.filter((x) => x !== v));
            else if (!max || cur.length < max) onChangeMany!([...cur, v]);
          } else {
            onChange?.(v);
            setOpen(false);
          }
        }}
      />
    </View>
  );
}

function OptionSheet({
  visible,
  title,
  options,
  selected,
  multi,
  max,
  searchable,
  onClose,
  onPick,
}: {
  visible: boolean;
  title: string;
  options: { value: string; label: string; hint?: string }[];
  selected: string[];
  multi: boolean;
  max?: number;
  searchable: boolean;
  onClose: () => void;
  onPick: (v: string) => void;
}) {
  const { color, space, radius, size } = useTheme();
  const { locale } = useLocale();
  const insets = useSafeAreaInsets();
  const t = useTranslations('forms');
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(q))
      : options;
  }, [options, query]);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('close')}
        onPress={onClose}
        style={{ flex: 1, backgroundColor: color.scrim }}
      />
      <View
        style={{
          maxHeight: '90%',
          backgroundColor: color.surface,
          borderTopLeftRadius: radius.lg,
          borderTopRightRadius: radius.lg,
          paddingBottom: insets.bottom + space[4],
        }}
      >
        <View style={{ alignItems: 'center', paddingTop: space[2] }}>
          <View style={{ width: 32, height: 4, borderRadius: 2, backgroundColor: color.border }} />
        </View>
        <View
          style={{ flexDirection: 'row', alignItems: 'center', padding: space[4], gap: space[2] }}
        >
          <Text variant="h3" accessibilityRole="header" style={{ flex: 1 }}>
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('close')}
            onPress={onClose}
            style={{
              width: size.touchMin,
              height: size.touchMin,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="x" color={color.ink} />
          </Pressable>
        </View>
        {searchable ? (
          <View style={{ paddingHorizontal: space[4], paddingBottom: space[2] }}>
            <View
              style={{
                minHeight: size.touchMin,
                flexDirection: 'row',
                alignItems: 'center',
                gap: space[2],
                paddingHorizontal: space[4],
                borderRadius: radius.pill,
                backgroundColor: color.surfaceSunken,
              }}
            >
              <Icon name="search" size={20} color={color.inkMuted} />
              <TextInput
                accessibilityLabel={t('search')}
                placeholder={t('search')}
                placeholderTextColor={color.inkSubtle}
                value={query}
                onChangeText={setQuery}
                style={[textStyle('body', locale), { flex: 1, color: color.ink }]}
              />
            </View>
          </View>
        ) : null}
        {multi && max ? (
          <Text variant="bodySm" tone="inkMuted" style={{ paddingHorizontal: space[4] }}>
            {t('chosenOfMax', { count: selected.length, max })}
          </Text>
        ) : null}
        <FlatList
          data={filtered}
          keyExtractor={(o) => o.value}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text variant="body" tone="inkMuted" style={{ padding: space[4] }}>
              {t('noMatches')}
            </Text>
          }
          renderItem={({ item }) => {
            const on = selected.includes(item.value);
            return (
              <Pressable
                accessibilityRole={multi ? 'checkbox' : 'radio'}
                accessibilityState={{ checked: on }}
                accessibilityLabel={item.hint ? `${item.label}, ${item.hint}` : item.label}
                onPress={() => onPick(item.value)}
                style={{
                  minHeight: size.touchMin,
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingHorizontal: space[4],
                  gap: space[3],
                  backgroundColor: on ? color.selectedBg : 'transparent',
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text variant="body" weight={on ? 600 : 400}>
                    {item.label}
                  </Text>
                  {item.hint ? (
                    <Text variant="caption" tone="inkMuted">
                      {item.hint}
                    </Text>
                  ) : null}
                </View>
                {on ? <Icon name="check" size={20} color={color.brandGreen} /> : null}
              </Pressable>
            );
          }}
        />
        {multi ? (
          <View style={{ paddingHorizontal: space[4], paddingTop: space[2] }}>
            <Button label={t('done')} onPress={onClose} />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

/** Android Stepper: "Step 2 of 8" above the bars; done = green, current = gold, upcoming = border. */
export function Stepper({
  current,
  total,
  label,
}: {
  current: number;
  total: number;
  label: string;
}) {
  const { color, space } = useTheme();
  const t = useTranslations('forms');
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={`${t('stepOf', { current, total })}: ${label}`}
      accessibilityValue={{ min: 1, max: total, now: current }}
      style={{ gap: space[2] }}
    >
      <Text variant="caption" tone="inkMuted">
        {t('stepOf', { current, total })} · {label}
      </Text>
      <View style={{ flexDirection: 'row', gap: space[1] }}>
        {Array.from({ length: total }, (_, i) => (
          <View
            key={i}
            style={{
              flex: 1,
              height: 4,
              borderRadius: 2,
              backgroundColor:
                i + 1 < current
                  ? color.brandGreen
                  : i + 1 === current
                    ? color.brandGold
                    : color.border,
            }}
          />
        ))}
      </View>
    </View>
  );
}

/** Determinate ProgressBar with a visible label and percentage. */
export function ProgressBar({ value, label }: { value: number; label: string }) {
  const { color, space } = useTheme();
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: pct }}
      style={{ gap: space[1] }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text variant="bodySm">{label}</Text>
        <Text variant="bodySm" weight={600}>{`${pct}%`}</Text>
      </View>
      <View
        style={{
          height: 8,
          borderRadius: 4,
          backgroundColor: color.surfaceSunken,
          overflow: 'hidden',
        }}
      >
        <View style={{ width: `${pct}%`, height: 8, backgroundColor: color.brandGreen }} />
      </View>
    </View>
  );
}

/**
 * OtpInput: six visible cells over one hidden input, so paste and Android SMS autofill
 * (autoComplete="sms-otp") fill all six at once. Wrong code keeps the digits and marks every cell.
 */
export function OtpInput({
  value,
  onChange,
  error,
  length = 6,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  error?: boolean;
  length?: number;
  label: string;
}) {
  const { color, space, radius } = useTheme();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(true);
  return (
    <Pressable accessible={false} onPress={() => input.current?.focus()}>
      <View
        style={{ flexDirection: 'row', gap: space[2], justifyContent: 'center' }}
        importantForAccessibility="no-hide-descendants"
      >
        {Array.from({ length }, (_, i) => {
          const active = focused && i === Math.min(value.length, length - 1);
          return (
            <View
              key={i}
              style={{
                width: 48,
                height: 52,
                borderRadius: radius.sm,
                borderWidth: error || active ? 2 : 1,
                borderColor: error ? color.danger : active ? color.brandGreen : color.borderStrong,
                backgroundColor: color.surface,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text variant="h2">{value[i] ?? ''}</Text>
            </View>
          );
        })}
      </View>
      <TextInput
        ref={input}
        testID="otp-input"
        accessibilityLabel={label}
        value={value}
        onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, length))}
        keyboardType="number-pad"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        autoFocus
        maxLength={length}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        caretHidden
        style={{ position: 'absolute', opacity: 0.01, width: '100%', height: 52 }}
      />
    </Pressable>
  );
}

/** A titled group inside a form (review screen, profile sections). */
export function Section({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  const { color, space, radius } = useTheme();
  return (
    <View
      style={{
        backgroundColor: color.surface,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: color.border,
        padding: space[4],
        gap: space[3],
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <Text variant="h3" accessibilityRole="header" style={{ flex: 1 }}>
          {title}
        </Text>
        {action}
      </View>
      {children}
    </View>
  );
}

/** DS Switch row: label and helper on the left, switch on the right; the whole row toggles. */
export function SwitchRow({
  label,
  help,
  value,
  onChange,
  disabled,
  testID,
}: {
  label: string;
  help?: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  testID?: string;
}) {
  const { color, space, size } = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={help}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      disabled={disabled}
      onPress={() => onChange(!value)}
      testID={testID}
      style={{
        minHeight: size.touchMin + 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[3],
        paddingVertical: space[2],
      }}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="body" weight={500}>
          {label}
        </Text>
        {help ? (
          <Text variant="bodySm" tone="inkMuted">
            {help}
          </Text>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        trackColor={{ false: color.borderStrong, true: color.brandGreen }}
        thumbColor={color.surface}
      />
    </Pressable>
  );
}
