import { useState } from 'react';
import { Text } from 'react-native';
import { Link, router, useLocalSearchParams } from 'expo-router';

import { AuthCard } from '@/components/AuthCard';
import { Button, ErrorBanner, SuccessBanner, TextField } from '@/components/ui';
import { ApiError, errorMessage } from '@/services/api';
import { authService } from '@/services/authService';
import { colors, spacing } from '@/theme';

export default function ResetPasswordScreen() {
  const params = useLocalSearchParams<{ email?: string; token?: string }>();
  const [form, setForm] = useState({
    email: params.email ?? '',
    token: params.token ?? '',
    password: '',
    password_confirmation: '',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const update = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async () => {
    const errors: Record<string, string> = {};
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) errors.email = 'Enter a valid email address.';
    if (!form.token.trim()) errors.token = 'Reset code is required.';
    if (form.password.length < 8) errors.password = 'Password must be at least 8 characters.';
    if (form.password !== form.password_confirmation) errors.password_confirmation = 'Passwords do not match.';
    setFieldErrors(errors);
    setError(null);
    if (Object.keys(errors).length) return;

    setSubmitting(true);
    try {
      setSuccess(await authService.resetPassword({ ...form, email: form.email.trim(), token: form.token.trim() }));
      setTimeout(() => router.replace('/login'), 1500);
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) setFieldErrors(e.fieldErrors());
      setError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthCard title="Reset password" subtitle="Enter the code sent to your email and a new password.">
      <ErrorBanner message={error} />
      <SuccessBanner message={success} />
      <TextField label="Email" value={form.email} onChangeText={update('email')} autoCapitalize="none" keyboardType="email-address" error={fieldErrors.email} />
      <TextField label="Reset code" value={form.token} onChangeText={update('token')} autoCapitalize="none" error={fieldErrors.token} />
      <TextField label="New password" value={form.password} onChangeText={update('password')} secureTextEntry error={fieldErrors.password} />
      <TextField
        label="Confirm new password"
        value={form.password_confirmation}
        onChangeText={update('password_confirmation')}
        secureTextEntry
        error={fieldErrors.password_confirmation}
      />
      <Button label="Reset password" onPress={submit} loading={submitting} />
      <Text style={{ marginTop: spacing.lg, textAlign: 'center' }}>
        <Link href="/login" style={{ color: colors.primary, fontWeight: '600' }}>
          Back to sign in
        </Link>
      </Text>
    </AuthCard>
  );
}
