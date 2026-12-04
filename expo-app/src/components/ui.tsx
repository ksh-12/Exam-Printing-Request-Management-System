import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useShellHeader } from '@/components/AppShell';
import { colors, radius, spacing, statusColors, WIDE_BREAKPOINT } from '@/theme';
import { isValidDate } from '@/utils/format';

export function Screen({
  children,
  scroll = true,
  refreshing,
  onRefresh,
}: {
  children: ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  if (!scroll) return <View style={styles.screen}>{children}</View>;
  return (
    <ScrollView
      style={styles.screenScroll}
      contentContainerStyle={styles.screen}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}
    >
      <View style={styles.screenInner}>{children}</View>
    </ScrollView>
  );
}

/** Sets the top-bar title/subtitle, optionally wires the top-bar search to this screen, and renders the screen's action row (if any). */
export function Title({
  children,
  subtitle,
  right,
  onBack,
  searchPlaceholder,
  onSearch,
  hideSearch,
}: {
  children: ReactNode;
  subtitle?: string;
  right?: ReactNode;
  onBack?: () => void;
  /** When set (with onSearch), the top-bar search box filters this screen instead of the global search. */
  searchPlaceholder?: string;
  onSearch?: (q: string) => void;
  /** Hide the top-bar search box entirely (page provides its own search UI). */
  hideSearch?: boolean;
}) {
  const { setHeader, setPageSearch } = useShellHeader();
  const title = typeof children === 'string' ? children : '';
  // Keep the latest handlers in refs so inline callbacks don't re-trigger the header effect.
  const backRef = useRef(onBack);
  backRef.current = onBack;
  const searchRef = useRef(onSearch);
  searchRef.current = onSearch;
  const hasBack = !!onBack;
  const hasSearch = !!onSearch;
  const hiddenSearch = !!hideSearch;
  useEffect(() => {
    setHeader(title, subtitle, hasBack ? () => backRef.current?.() : undefined);
    setPageSearch(searchPlaceholder, hasSearch ? (q: string) => searchRef.current?.(q) : undefined, hiddenSearch);
    return () => setPageSearch();
  }, [title, subtitle, hasBack, hasSearch, hiddenSearch, searchPlaceholder, setHeader, setPageSearch]);
  return right ? <View style={[styles.titleRow, { justifyContent: 'flex-end' }]}>{right}</View> : null;
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View style={[styles.rowBetween, { marginBottom: spacing.sm, marginTop: spacing.sm }]}>
      <Text style={styles.sectionTitle}>{children}</Text>
      {right}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle | ViewStyle[] }) {
  return <View style={[styles.card, style as ViewStyle]}>{children}</View>;
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'warning';
  compact?: boolean;
};

export function Button({ label, onPress, loading, disabled, variant = 'primary', compact }: ButtonProps) {
  const isDisabled = disabled || loading;
  const palette = {
    primary: { bg: colors.primary, fg: '#fff', border: colors.primary },
    secondary: { bg: colors.surface, fg: colors.primary, border: colors.primary },
    danger: { bg: colors.danger, fg: '#fff', border: colors.danger },
    warning: { bg: colors.warning, fg: '#fff', border: colors.warning },
    ghost: { bg: 'transparent', fg: colors.primary, border: 'transparent' },
  }[variant];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!isDisabled }}
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        { backgroundColor: palette.bg, borderColor: palette.border },
        isDisabled && { opacity: 0.5 },
        pressed && { opacity: 0.75 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.fg} />
      ) : (
        <Text style={[styles.buttonText, compact && { fontSize: 13 }, { color: palette.fg }]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function ButtonRow({ children }: { children: ReactNode }) {
  return <View style={styles.buttonRow}>{children}</View>;
}

type FieldProps = TextInputProps & { label: string; error?: string; hint?: string; required?: boolean };

export function TextField({ label, error, hint, required, style, ...props }: FieldProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={{ color: colors.danger }}> *</Text> : null}
      </Text>
      <TextInput
        placeholderTextColor={colors.textMuted}
        style={[styles.input, props.multiline && { minHeight: 90, textAlignVertical: 'top' }, error ? { borderColor: colors.danger } : null, style]}
        {...props}
      />
      {hint && !error ? <Text style={styles.hint}>{hint}</Text> : null}
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

/** Password input with a show/hide toggle. */
export function PasswordField({ label, error, hint, required, ...props }: FieldProps) {
  const [visible, setVisible] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={{ color: colors.danger }}> *</Text> : null}
      </Text>
      <View style={[styles.input, styles.passwordWrap, error ? { borderColor: colors.danger } : null]}>
        <TextInput
          placeholderTextColor={colors.textMuted}
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.passwordInput}
          {...props}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={visible ? 'Hide password' : 'Show password'}
          onPress={() => setVisible((v) => !v)}
          hitSlop={8}
        >
          <Text style={{ color: colors.primary, fontWeight: '600', fontSize: 13 }}>{visible ? 'Hide' : 'Show'}</Text>
        </Pressable>
      </View>
      {hint && !error ? <Text style={styles.hint}>{hint}</Text> : null}
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

/** Converts a stored ISO date (YYYY-MM-DD) to the display format (MM/DD/YYYY). */
const isoToUs = (iso: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}` : iso;

/** Parses a complete MM/DD/YYYY display value back to ISO; '' when incomplete. */
const usToIso = (text: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  return m ? `${m[3]}-${m[1]}-${m[2]}` : '';
};

/** Masked MM/DD/YYYY input; the form value stays ISO (YYYY-MM-DD) for the API. */
export function DateField({ label = 'Exam Date', value, onChange, error, required }: { label?: string; value: string; onChange: (v: string) => void; error?: string; required?: boolean }) {
  const [text, setText] = useState(() => isoToUs(value));

  // Keep the displayed text in sync when the form value changes externally
  // (e.g. editing an existing record), but never while the user is typing.
  useEffect(() => {
    setText((t) => (usToIso(t) === value ? t : isoToUs(value)));
  }, [value]);

  const handleChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 8);
    const formatted = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)]
      .filter(Boolean)
      .join('/');
    setText(formatted);
    onChange(digits.length === 8 ? usToIso(formatted) : formatted);
  };

  const preview = isValidDate(value)
    ? new Date(`${value}T00:00:00`).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
    : null;
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={{ color: colors.danger }}> *</Text> : null}
      </Text>
      <View style={[styles.input, styles.passwordWrap, error ? { borderColor: colors.danger } : null]}>
        <TextInput
          value={text}
          onChangeText={handleChange}
          placeholder="MM/DD/YYYY"
          placeholderTextColor={colors.textMuted}
          keyboardType="number-pad"
          style={styles.passwordInput}
        />
        <Ionicons name="calendar-outline" size={16} color={colors.textMuted} />
      </View>
      {preview && !error ? <Text style={styles.hint}>{preview}</Text> : null}
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

export type Option = { label: string; value: string };

/** Compact dropdown input (mockup select) that opens a modal option list. */
export function DropdownField({
  label,
  options,
  value,
  onChange,
  error,
  required,
  placeholder = 'Select…',
  displayValue,
  compact,
  icon,
}: {
  label?: string;
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  error?: string;
  required?: boolean;
  placeholder?: string;
  displayValue?: string;
  /** Toolbar styling: smaller box, no bottom margin. */
  compact?: boolean;
  /** Optional leading icon inside the select box. */
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  const [open, setOpen] = useState(false);
  const shown = displayValue ?? options.find((o) => o.value === value)?.label ?? (value || '');
  return (
    <View style={compact ? undefined : styles.field}>
      {label ? (
        <Text style={styles.label}>
          {label}
          {required ? <Text style={{ color: colors.danger }}> *</Text> : null}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        style={[styles.input, styles.dropdown, compact && styles.dropdownCompact, error ? { borderColor: colors.danger } : null]}
      >
        {icon ? <Ionicons name={icon} size={14} color={colors.textMuted} style={{ marginRight: 6 }} /> : null}
        <Text style={[styles.dropdownText, compact && { fontSize: 13 }, !shown && { color: colors.textMuted }]} numberOfLines={1}>
          {shown || placeholder}
        </Text>
        <Ionicons name="chevron-down" size={15} color={colors.textMuted} />
      </Pressable>
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.dropdownBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Close" />
          <View style={styles.dropdownSheet}>
            {label ? <Text style={styles.dropdownTitle}>{label}</Text> : null}
            <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
              {options.map((o) => {
                const active = o.value === value;
                return (
                  <Pressable
                    key={o.value}
                    onPress={() => {
                      onChange(o.value);
                      setOpen(false);
                    }}
                    style={[styles.dropdownOption, active && { backgroundColor: colors.primaryLight }]}
                  >
                    <Text style={[styles.dropdownOptionText, active && { color: colors.primaryDark, fontWeight: '700' }]}>
                      {o.label}
                    </Text>
                    {active ? <Ionicons name="checkmark" size={16} color={colors.primary} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

export function SelectField({
  label,
  options,
  value,
  onChange,
  error,
  required,
  emptyText = 'No options available.',
}: {
  label: string;
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  error?: string;
  required?: boolean;
  emptyText?: string;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={{ color: colors.danger }}> *</Text> : null}
      </Text>
      {options.length === 0 ? <Text style={styles.hint}>{emptyText}</Text> : null}
      <View style={styles.chipWrap}>
        {options.map((option) => (
          <Chip key={option.value} label={option.label} active={value === option.value} onPress={() => onChange(option.value)} />
        ))}
      </View>
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive]}
    >
      <Text style={{ color: active ? colors.primaryDark : colors.textMuted, fontSize: 12, fontWeight: active ? '700' : '600' }}>{label}</Text>
    </Pressable>
  );
}

export function FilterChips({ options, value, onChange }: { options: Option[]; value: string; onChange: (v: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.md, flexGrow: 0 }}>
      {options.map((option) => (
        <Chip key={option.label} label={option.label} active={value === option.value} onPress={() => onChange(option.value)} />
      ))}
    </ScrollView>
  );
}

export function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      style={styles.checkboxRow}
    >
      <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
        {checked ? <Text style={{ color: '#fff', fontWeight: '700' }}>✓</Text> : null}
      </View>
      <Text style={{ color: colors.text, flex: 1 }}>{label}</Text>
    </Pressable>
  );
}

export function SearchBar({
  value,
  onChangeText,
  onSubmit,
  placeholder = 'Search...',
}: {
  value: string;
  onChangeText: (v: string) => void;
  onSubmit: () => void;
  placeholder?: string;
}) {
  return (
    <View style={styles.searchRow}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        returnKeyType="search"
        style={[styles.input, { flex: 1 }]}
      />
      <View style={{ width: spacing.sm }} />
      <Button label="Search" onPress={onSubmit} compact />
    </View>
  );
}

export function ErrorBanner({ message, onRetry }: { message?: string | null; onRetry?: () => void }) {
  if (!message) return null;
  return (
    <View accessibilityRole="alert" style={styles.errorBanner}>
      <Text style={{ color: colors.danger, flex: 1 }}>{message}</Text>
      {onRetry ? <Button label="Retry" variant="ghost" compact onPress={onRetry} /> : null}
    </View>
  );
}

export function SuccessBanner({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <View style={styles.successBanner}>
      <Text style={{ color: colors.success }}>{message}</Text>
    </View>
  );
}

export function Loading({ label = 'Loading...' }: { label?: string }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={styles.muted}>{label}</Text>
    </View>
  );
}

export function EmptyState({ title, message, action }: { title: string; message?: string; action?: ReactNode }) {
  return (
    <View style={[styles.center, styles.empty]}>
      <Text style={styles.emptyIcon}>○</Text>
      <Text style={styles.emptyTitle}>{title}</Text>
      {message ? <Text style={[styles.muted, { textAlign: 'center' }]}>{message}</Text> : null}
      {action}
    </View>
  );
}

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  under_review: 'Staff Review',
  recommended_for_approval: 'Recommended',
  revision_required: 'Returned',
  queued: 'Queued',
  printing: 'Printing',
  on_hold: 'On Hold',
  completed: 'Completed',
  released: 'Released',
  approved: 'Approved',
  rejected: 'Rejected',
};

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const value = status ?? 'unknown';
  const { bg, fg } = statusColors(value);
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color: fg }]}>{STATUS_LABELS[value] ?? value.replace(/_/g, ' ')}</Text>
    </View>
  );
}

const STAT_TONES = {
  primary: { bg: colors.successLight, fg: colors.success },
  warning: { bg: colors.warningLight, fg: colors.warning },
  danger: { bg: colors.dangerLight, fg: colors.danger },
  info: { bg: colors.infoLight, fg: colors.info },
  purple: { bg: colors.purpleLight, fg: colors.purple },
} as const;

export function StatCard({ label, value, tone = 'primary', icon, compact = false }: { label: string; value: string | number; tone?: keyof typeof STAT_TONES; icon?: keyof typeof Ionicons.glyphMap; compact?: boolean }) {
  const palette = STAT_TONES[tone];
  return (
    <View style={[styles.card, styles.stat, compact && styles.statCompact]}>
      <View style={[styles.statIcon, compact && styles.statIconCompact, { backgroundColor: palette.bg }]}>
        <Ionicons name={icon ?? 'stats-chart'} size={compact ? 14 : 18} color={palette.fg} />
      </View>
      <Text style={compact ? styles.statValueCompact : styles.statValue}>{value}</Text>
      <Text style={[styles.statLabel, compact && styles.statLabelCompact]}>{label}</Text>
    </View>
  );
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <View style={styles.statGrid}>{children}</View>;
}

export function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <View style={{ flex: 1 }}>
        {typeof value === 'string' || typeof value === 'number' || value == null ? (
          <Text style={styles.infoValue}>{value === null || value === undefined || value === '' ? '—' : value}</Text>
        ) : (
          value
        )}
      </View>
    </View>
  );
}

/** Underline tab bar with optional count badges (mockup style). */
export function Tabs({ tabs, value, onChange }: { tabs: { key: string; label: string; count?: number }[]; value: string; onChange: (key: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={styles.tabsRow}>
        {tabs.map((t) => {
          const active = t.key === value;
          return (
            <Pressable key={t.key} onPress={() => onChange(t.key)} style={[styles.tab, active && styles.tabActive]}>
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
              {t.count != null ? (
                <View style={[styles.tabCount, active && { backgroundColor: colors.primary }]}>
                  <Text style={[styles.tabCountText, active && { color: '#fff' }]}>{t.count}</Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label?: string }) {
  const row = (
    <Switch
      value={value}
      onValueChange={onChange}
      trackColor={{ false: '#CBD5E1', true: colors.primary }}
      thumbColor="#fff"
      ios_backgroundColor="#CBD5E1"
    />
  );
  if (!label) return row;
  return (
    <Pressable onPress={() => onChange(!value)} style={styles.toggleRow}>
      {label ? <Text style={styles.toggleLabel}>{label}</Text> : null}
      {row}
    </Pressable>
  );
}

export function ProgressBar({ value, total, color = colors.success, height = 7 }: { value: number; total: number; color?: string; height?: number }) {
  const pct = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <View style={[styles.progressTrack, { height, borderRadius: height / 2 }]}>
      <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: color, borderRadius: height / 2 }]} />
    </View>
  );
}

/** Pills for picking one option, with a checkmark on the active one (mockup form style). */
export function ChoicePills({ options, value, onChange }: { options: Option[]; value: string; onChange: (v: string) => void }) {
  return (
    <View style={styles.pillRow}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={[styles.pill, active && styles.pillActive]}
          >
            {active ? <Ionicons name="checkmark" size={13} color={colors.primary} style={{ marginRight: 4 }} /> : null}
            <Text style={[styles.pillText, active && styles.pillTextActive]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function IconButton({ icon, onPress, color = colors.textMuted, size = 17, label }: { icon: keyof typeof Ionicons.glyphMap; onPress: () => void; color?: string; size?: number; label?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={styles.iconButton}>
      <Ionicons name={icon} size={size} color={color} />
    </Pressable>
  );
}

export function Avatar({ name, size = 34, color = colors.purple }: { name: string; size?: number; color?: string }) {
  const letters = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontWeight: '700', fontSize: size * 0.38 }}>{letters}</Text>
    </View>
  );
}

export function Pagination({
  page,
  lastPage,
  total,
  perPage,
  loading,
  onChange,
}: {
  page: number;
  lastPage: number;
  total?: number;
  /** When provided (with total), shows "Showing a–b of N records" plus numbered page buttons. */
  perPage?: number;
  loading?: boolean;
  onChange: (page: number) => void;
}) {
  if (lastPage <= 1 && !total) return null;

  if (perPage && total !== undefined) {
    const start = total === 0 ? 0 : (page - 1) * perPage + 1;
    const end = Math.min(total, page * perPage);
    return (
      <View style={[styles.rowBetween, { marginTop: spacing.md }]}>
        <Text style={styles.muted}>{`Showing ${start}–${end} of ${total} records`}</Text>
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <Pressable accessibilityRole="button" disabled={page <= 1 || loading} onPress={() => onChange(page - 1)} style={[styles.pageNavBtn, (page <= 1 || loading) && { opacity: 0.4 }]}>
            <Ionicons name="chevron-back" size={13} color={colors.text} />
            <Text style={styles.pageNavBtnText}>Previous</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={page >= lastPage || loading} onPress={() => onChange(page + 1)} style={[styles.pageNavBtn, (page >= lastPage || loading) && { opacity: 0.4 }]}>
            <Text style={styles.pageNavBtnText}>Next</Text>
            <Ionicons name="chevron-forward" size={13} color={colors.text} />
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.rowBetween, { marginTop: spacing.md }]}>
      <Button label="‹ Previous" variant="secondary" compact disabled={page <= 1 || loading} onPress={() => onChange(page - 1)} />
      <Text style={styles.muted}>
        Page {page} of {Math.max(lastPage, 1)}
        {total !== undefined ? ` · ${total} records` : ''}
      </Text>
      <Button label="Next ›" variant="secondary" compact disabled={page >= lastPage || loading} onPress={() => onChange(page + 1)} />
    </View>
  );
}

export const styles = StyleSheet.create({
  screenScroll: { flex: 1, backgroundColor: colors.background },
  screen: { flexGrow: 1, padding: spacing.lg, backgroundColor: colors.background },
  screenInner: { width: '100%', maxWidth: 1200, alignSelf: 'center' },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginBottom: spacing.sm, gap: spacing.sm },
  titleActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  title: { fontSize: 22, fontWeight: '700', color: colors.text },
  subtitle: { marginTop: spacing.xs, color: colors.textMuted },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  button: {
    minHeight: 34,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  buttonCompact: { minHeight: 30, paddingHorizontal: spacing.sm + 2 },
  buttonText: { fontWeight: '600', fontSize: 13 },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  field: { marginBottom: spacing.md },
  label: { marginBottom: spacing.xs, color: colors.text, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 15,
  },
  hint: { color: colors.textMuted, marginTop: spacing.xs, fontSize: 12 },
  dropdown: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  dropdownCompact: { paddingVertical: spacing.xs + 2, minWidth: 150 },
  dropdownText: { flex: 1, color: colors.text, fontSize: 15 },
  dropdownBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.4)', alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  dropdownSheet: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.sm,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  dropdownTitle: { fontSize: 13, fontWeight: '700', color: colors.textMuted, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
  dropdownOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm + 2 },
  dropdownOptionText: { fontSize: 14, color: colors.text, flex: 1 },
  passwordWrap: { flexDirection: 'row', alignItems: 'center', paddingVertical: 0 },
  passwordInput: { flex: 1, minWidth: 0, paddingVertical: spacing.sm + 2, color: colors.text, fontSize: 15, outlineStyle: 'none' } as object,
  fieldError: { color: colors.danger, marginTop: spacing.xs, fontSize: 13 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    marginRight: spacing.sm,
    marginBottom: spacing.sm,
    backgroundColor: colors.background,
  },
  chipActive: { backgroundColor: colors.primaryLight, borderColor: colors.primary },
  pageBtn: { minWidth: 26, height: 26, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  pageBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pageNavBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 6, backgroundColor: colors.surface, paddingHorizontal: 10, paddingVertical: 5 },
  pageNavBtnText: { fontSize: 12, fontWeight: '600', color: colors.text },
  checkboxRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm, gap: spacing.sm },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: { backgroundColor: colors.primary },
  searchRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.dangerLight,
    borderRadius: radius.sm,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  successBanner: { backgroundColor: '#E8F5E9', borderRadius: radius.sm, padding: spacing.md, marginBottom: spacing.md },
  center: { alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  empty: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface },
  emptyIcon: { fontSize: 32, color: colors.border },
  muted: { color: colors.textMuted, marginTop: spacing.xs },
  emptyTitle: { fontSize: 16, fontWeight: '600', color: colors.text, marginTop: spacing.sm },
  badge: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: spacing.sm + 2, paddingVertical: 3 },
  badgeText: { fontSize: 12, fontWeight: '600', textTransform: 'capitalize' },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -spacing.xs, marginBottom: spacing.sm },
  stat: { flexGrow: 1, flexBasis: 170, marginHorizontal: spacing.xs, borderTopWidth: 4 },
  statCompact: { flexBasis: 120, padding: spacing.sm, paddingTop: spacing.sm + 2, marginBottom: spacing.sm, borderTopWidth: 3 },
  statValue: { fontSize: 26, fontWeight: '700' },
  statValueCompact: { fontSize: 19, fontWeight: '700' },
  statLabel: { color: colors.textMuted, marginTop: spacing.xs },
  statLabelCompact: { fontSize: 11, marginTop: 2 },
  infoRow: {
    flexDirection: 'row',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing.md,
  },
  infoLabel: { width: 150, color: colors.textMuted },
  infoValue: { color: colors.text, fontWeight: '500' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  statIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  statIconCompact: { width: 26, height: 26, borderRadius: 8, marginBottom: spacing.xs },
  tabsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.background,
    marginBottom: spacing.sm,
  },
  tabActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  tabText: { fontSize: 12, color: colors.textMuted, fontWeight: '600' },
  tabTextActive: { color: colors.primaryDark, fontWeight: '700' },
  tabCount: { minWidth: 18, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E5EDF0' },
  tabCountText: { fontSize: 10, fontWeight: '700', color: colors.text },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, gap: spacing.md },
  toggleLabel: { fontSize: 14, color: colors.text, flex: 1 },
  progressTrack: { backgroundColor: colors.border, overflow: 'hidden', width: '100%' },
  progressFill: { height: '100%' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  pill: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: 9, backgroundColor: colors.surface },
  pillActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  pillText: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  pillTextActive: { color: colors.primaryDark },
  iconButton: { padding: 6 },
});
