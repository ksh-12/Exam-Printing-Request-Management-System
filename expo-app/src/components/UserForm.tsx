import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ApiError, errorMessage } from '@/services/api';
import type { ManagedUser, Role } from '@/services/types';
import { userService, type UserInput } from '@/services/userService';
import { Button, ButtonRow, DropdownField, ErrorBanner, TextField } from './ui';
import { colors, radius, spacing } from '@/theme';

const ROLES: { value: Role; label: string }[] = [
  { value: 'faculty', label: 'Faculty' },
  { value: 'staff', label: 'Staff' },
  { value: 'admin', label: 'Admin' },
];

const OFFICES = [
  'Reproduction Office',
  'College of Computer Studies',
  'College of Education',
  'College of Nursing',
  'College of Business',
].map((v) => ({ label: v, value: v }));

const PRESETS: Record<Role, { label: string; value: string }[]> = {
  faculty: [{ label: 'Faculty (default)', value: 'faculty' }],
  staff: [
    { label: 'Printing Staff (default)', value: 'printing-staff' },
    { label: 'Printing Staff + Issues', value: 'printing-issues' },
  ],
  admin: [{ label: 'Full administrator', value: 'admin' }],
};

function randomPassword() {
  return `Minsu!${Math.random().toString(36).slice(2, 10)}`;
}

export function UserForm({
  existing,
  defaultRole,
  onSaved,
  onCancel,
}: {
  existing?: ManagedUser;
  defaultRole?: Role;
  onSaved: (user: ManagedUser) => void;
  onCancel?: () => void;
}) {
  const nameParts = (existing?.name ?? '').trim().split(/\s+/);
  const [form, setForm] = useState({
    role: (existing?.role ?? defaultRole ?? 'faculty') as Role,
    firstName: existing ? (nameParts[0] ?? '') : '',
    lastName: existing ? (nameParts.slice(1).join(' ') ?? '') : '',
    email: existing?.email ?? '',
    employeeId: existing?.employeeId ?? '',
    office: existing?.department ?? OFFICES[0].value,
    preset: 'printing-staff',
    phone: existing?.phone ?? '',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const errors: Record<string, string> = {};
    if (!form.firstName.trim()) errors.firstName = 'Required.';
    if (!form.lastName.trim()) errors.lastName = 'Required.';
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) errors.email = 'Enter a valid email address.';
    if (!form.employeeId.trim()) errors.employeeId = 'Required.';
    setFieldErrors(errors);
    setError(null);
    if (Object.keys(errors).length) return;

    const input: UserInput = {
      name: `${form.firstName.trim()} ${form.lastName.trim()}`.trim(),
      email: form.email.trim(),
      role: form.role,
      employeeId: form.employeeId.trim(),
      department: form.office,
      phone: form.phone.trim(),
      password: existing ? undefined : randomPassword(),
    };

    setSaving(true);
    try {
      onSaved(existing ? await userService.update(existing.id, input) : await userService.create(input));
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) setFieldErrors(e.fieldErrors());
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <ErrorBanner message={error} />
      <Text style={styles.fieldLabel}>Role <Text style={{ color: colors.danger }}>*</Text></Text>
      <View style={styles.roleRow}>
        {ROLES.map((r) => (
          <Pressable key={r.value} accessibilityRole="button" onPress={() => setForm((f) => ({ ...f, role: r.value, preset: PRESETS[r.value][0].value }))} style={[styles.rolePill, form.role === r.value && styles.rolePillActive]}>
            <Text style={[styles.roleText, form.role === r.value && { color: colors.primaryDark, fontWeight: '700' }]}>{r.label}</Text>
          </Pressable>
        ))}
      </View>
      {fieldErrors.role ? <Text style={styles.fieldError}>{fieldErrors.role}</Text> : null}

      <View style={styles.rowFields}>
        <View style={{ flex: 1 }}>
          <TextField label="First Name" required value={form.firstName} onChangeText={(v) => setForm((f) => ({ ...f, firstName: v }))} error={fieldErrors.firstName} />
        </View>
        <View style={{ flex: 1 }}>
          <TextField label="Last Name" required value={form.lastName} onChangeText={(v) => setForm((f) => ({ ...f, lastName: v }))} error={fieldErrors.lastName} />
        </View>
      </View>
      <View style={styles.rowFields}>
        <View style={{ flex: 1 }}>
          <TextField label="Email" required value={form.email} onChangeText={(v) => setForm((f) => ({ ...f, email: v }))} autoCapitalize="none" keyboardType="email-address" error={fieldErrors.email} />
        </View>
        <View style={{ flex: 1 }}>
          <TextField label="Employee ID" required value={form.employeeId} onChangeText={(v) => setForm((f) => ({ ...f, employeeId: v }))} placeholder="STF-2026-0013" error={fieldErrors.employeeId} />
        </View>
      </View>
      <View style={styles.rowFields}>
        <View style={{ flex: 1 }}>
          <DropdownField label="Office" options={OFFICES} value={form.office} onChange={(v) => setForm((f) => ({ ...f, office: v }))} />
        </View>
        <View style={{ flex: 1 }}>
          <DropdownField label="Permission preset" options={PRESETS[form.role]} value={form.preset} onChange={(v) => setForm((f) => ({ ...f, preset: v }))} />
        </View>
      </View>

      <View style={styles.noteBox}>
        <Ionicons name="mail-outline" size={14} color={colors.primaryDark} style={{ marginTop: 1 }} />
        <Text style={styles.noteText}>An activation link will be emailed. The account action is recorded in the audit log.</Text>
      </View>

      <ButtonRow>
        {onCancel ? <Button label="Cancel" variant="secondary" onPress={onCancel} /> : null}
        <Button label={existing ? 'Save changes' : 'Create Account'} onPress={save} loading={saving} />
      </ButtonRow>
    </>
  );
}

const styles = StyleSheet.create({
  fieldLabel: { fontSize: 12, fontWeight: '600', color: colors.textMuted, marginBottom: 5 },
  roleRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm },
  rolePill: {
    flex: 1, alignItems: 'center', borderWidth: 1.5, borderColor: colors.border, borderRadius: radius.sm,
    paddingVertical: 8, backgroundColor: colors.surface,
  },
  rolePillActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  roleText: { fontSize: 12, fontWeight: '600', color: colors.text },
  rowFields: { flexDirection: 'row', gap: spacing.sm },
  fieldError: { color: colors.danger, fontSize: 11, marginTop: -4, marginBottom: 6 },
  noteBox: {
    flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start',
    backgroundColor: colors.primaryLight, borderRadius: radius.sm, padding: spacing.md,
    marginTop: spacing.xs, marginBottom: spacing.sm,
  },
  noteText: { flex: 1, fontSize: 12, color: colors.primaryDark, lineHeight: 17 },
});
