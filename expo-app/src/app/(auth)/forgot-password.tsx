import { useState } from 'react';
import { Text } from 'react-native';
import { Link, router } from 'expo-router';

import { AuthCard } from '@/components/AuthCard';
import { Button, ErrorBanner, SuccessBanner, TextField } from '@/components/ui';
import { ApiError, errorMessage } from '@/services/api';
import { authService } from '@/services/authService';
import { colors, spacing } from '@/theme';

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setError(null);
    setSuccess(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setFieldError('Enter a valid email address.');
      return;
    }
    setFieldError(undefined);
    setSubmitting(true);
    try {
      setSuccess(await authService.forgotPassword(email.trim()));
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) setFieldError(e.fieldErrors().email);
      setError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthCard title="Forgot password" subtitle="We will email you a password reset code.">
      <ErrorBanner message={error} />
      <SuccessBanner message={success} />
      <TextField
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        error={fieldError}
        onSubmitEditing={submit}
      />
      <Button label="Send reset code" onPress={submit} loading={submitting} />
      {success ? (
        <Button
          label="I have a reset code"
          variant="secondary"
          onPress={() => router.navigate({ pathname: '/reset-password', params: { email: email.trim() } })}
        />
      ) : null}
      <Text style={{ marginTop: spacing.lg, textAlign: 'center' }}>
        <Link href="/login" style={{ color: colors.primary, fontWeight: '600' }}>
          Back to sign in
        </Link>
      </Text>
    </AuthCard>
  );
}
