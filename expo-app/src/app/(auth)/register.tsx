import { useState } from 'react';
import { Text } from 'react-native';
import { Link } from 'expo-router';

import { AuthCard } from '@/components/AuthCard';
import { Button, ErrorBanner, TextField } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { ApiError, errorMessage } from '@/services/api';
import { colors, spacing } from '@/theme';

const EMPTY_FORM = { name: '', email: '', password: '', password_confirmation: '' };

export default function RegisterScreen() {
  const { register } = useAuth();
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const update = (key: keyof typeof EMPTY_FORM) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const validate = () => {
    const errors: Record<string, string> = {};
    if (!form.name.trim()) errors.name = 'Full name is required.';
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) errors.email = 'Enter a valid email address.';
    if (form.password.length < 8) errors.password = 'Password must be at least 8 characters.';
    if (form.password !== form.password_confirmation) errors.password_confirmation = 'Passwords do not match.';
    return errors;
  };

  const submit = async () => {
    const localErrors = validate();
    setFieldErrors(localErrors);
    setError(null);
    if (Object.keys(localErrors).length) return;

    setSubmitting(true);
    try {
      // Registration always creates a Faculty account; the server ignores any role input.
      await register({ ...form, name: form.name.trim(), email: form.email.trim() });
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) setFieldErrors(e.fieldErrors());
      setError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthCard title="Faculty registration" subtitle="Create a Faculty account to submit printing requests">
      <ErrorBanner message={error} />
      <TextField label="Full name" value={form.name} onChangeText={update('name')} error={fieldErrors.name} />
      <TextField
        label="Email"
        value={form.email}
        onChangeText={update('email')}
        autoCapitalize="none"
        keyboardType="email-address"
        error={fieldErrors.email}
      />
      <TextField
        label="Password"
        value={form.password}
        onChangeText={update('password')}
        secureTextEntry
        error={fieldErrors.password}
      />
      <TextField
        label="Confirm password"
        value={form.password_confirmation}
        onChangeText={update('password_confirmation')}
        secureTextEntry
        error={fieldErrors.password_confirmation}
      />
      <Button label="Create account" onPress={submit} loading={submitting} />
      <Text style={{ marginTop: spacing.lg, textAlign: 'center', color: colors.textMuted }}>
        Already registered?{' '}
        <Link href="/login" style={{ color: colors.primary, fontWeight: '600' }}>
          Sign in
        </Link>
      </Text>
    </AuthCard>
  );
}
