import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';

import { AUTH_TEAL, AuthButton, AuthCard, IconField } from '@/components/AuthCard';
import { ErrorBanner } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { ApiError, errorMessage } from '@/services/api';
import { spacing } from '@/theme';

export default function LoginScreen() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const localErrors: Record<string, string> = {};
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) localErrors.email = 'Enter a valid email address.';
    if (!password) localErrors.password = 'Password is required.';
    setFieldErrors(localErrors);
    setError(null);
    if (Object.keys(localErrors).length) return;

    setSubmitting(true);
    try {
      await login(email.trim(), password);
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) setFieldErrors(e.fieldErrors());
      setError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthCard title="Sign in to your account" hideTitleOnMobile>
      <ErrorBanner message={error} />
      <IconField
        icon="mail"
        label="Email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        returnKeyType="next"
        error={fieldErrors.email}
      />
      <IconField
        icon="lock-closed"
        label="Password"
        secure
        value={password}
        onChangeText={setPassword}
        autoCapitalize="none"
        autoComplete="password"
        returnKeyType="go"
        onSubmitEditing={submit}
        error={fieldErrors.password}
      />

      <Text style={styles.small}>
        Forgot your password?{' '}
        <Link href="/forgot-password" style={styles.link}>
          Recover
        </Link>
      </Text>

      <AuthButton label="Sign in" onPress={submit} loading={submitting} />

      <View style={styles.registerRow}>
        <Text style={styles.small}>
          New faculty member?{' '}
          <Link href="/register" style={styles.link}>
            Create an account
          </Link>
        </Text>
        <Text style={styles.note}>Staff and Admin accounts are created by the Business Center administrator.</Text>
      </View>
    </AuthCard>
  );
}

const styles = StyleSheet.create({
  small: { color: '#4B5563', fontSize: 12, marginBottom: spacing.sm, marginTop: spacing.xs },
  link: { color: AUTH_TEAL, fontWeight: '700', textDecorationLine: 'underline' },
  registerRow: { marginTop: spacing.lg },
  note: { color: '#6B7280', fontSize: 11 },
});
