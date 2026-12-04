import { useState } from 'react';
import { Text } from 'react-native';

import { useDialog } from '@/components/Dialog';
import { Button, ButtonRow, Card, ErrorBanner, InfoRow, Screen, SectionTitle, SuccessBanner, TextField, Title } from '@/components/ui';
import { getApiUrl } from '@/config/env';
import { useAuth } from '@/context/AuthContext';
import { ApiError, errorMessage } from '@/services/api';
import { authService } from '@/services/authService';
import { colors } from '@/theme';

const EMPTY = { current_password: '', password: '', password_confirmation: '' };

export default function AccountSettingsScreen() {
  const { logout } = useAuth();
  const { confirm } = useDialog();
  const [form, setForm] = useState(EMPTY);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const update = (key: keyof typeof EMPTY) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const changePassword = async () => {
    const errors: Record<string, string> = {};
    if (!form.current_password) errors.current_password = 'Current password is required.';
    if (form.password.length < 8) errors.password = 'New password must be at least 8 characters.';
    if (form.password !== form.password_confirmation) errors.password_confirmation = 'Passwords do not match.';
    setFieldErrors(errors);
    setError(null);
    setSuccess(null);
    if (Object.keys(errors).length) return;

    setSaving(true);
    try {
      setSuccess(await authService.changePassword(form));
      setForm(EMPTY);
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) setFieldErrors(e.fieldErrors());
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <Title subtitle="Security and session settings">Account Settings</Title>
      <SuccessBanner message={success} />
      <ErrorBanner message={error} />
      <Card>
        <SectionTitle>Change password</SectionTitle>
        <TextField label="Current password" secureTextEntry value={form.current_password} onChangeText={update('current_password')} error={fieldErrors.current_password} />
        <TextField label="New password" secureTextEntry value={form.password} onChangeText={update('password')} error={fieldErrors.password} hint="At least 8 characters." />
        <TextField label="Confirm new password" secureTextEntry value={form.password_confirmation} onChangeText={update('password_confirmation')} error={fieldErrors.password_confirmation} />
        <ButtonRow>
          <Button label="Update password" onPress={changePassword} loading={saving} />
        </ButtonRow>
      </Card>
      <Card>
        <SectionTitle>Session</SectionTitle>
        <InfoRow label="Connected API" value={getApiUrl()} />
        <Text style={{ color: colors.textMuted, marginTop: 8 }}>Logging out revokes your current access token on the server.</Text>
        <ButtonRow>
          <Button
            label="Log out"
            variant="danger"
            onPress={async () => {
              if (await confirm({ title: 'Log out', message: 'Are you sure you want to logout?', confirmLabel: 'Log out', destructive: true })) {
                await logout();
              }
            }}
          />
        </ButtonRow>
      </Card>
    </Screen>
  );
}
