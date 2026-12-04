import { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { useDialog } from '@/components/Dialog';
import { RoleGuard } from '@/components/RoleGuard';
import { Button, ButtonRow, Card, Checkbox, EmptyState, ErrorBanner, Loading, Screen, SuccessBanner, TextField, Title } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { ApiError, errorMessage } from '@/services/api';
import { settingsService } from '@/services/systemService';
import { colors } from '@/theme';

function SystemSettings() {
  const { confirm } = useDialog();
  const { data, loading, error, reload } = useApiData(() => settingsService.list(), [], { key: 'settings:list' });
  const [values, setValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setValues(Object.fromEntries(data.map((s) => [s.key, s.value ?? ''])));
  }, [data]);

  const save = async () => {
    const errors: Record<string, string> = {};
    data?.forEach((s) => {
      if (s.type === 'number' && values[s.key] !== '' && Number.isNaN(Number(values[s.key]))) errors[s.key] = 'Must be a number.';
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    if (!(await confirm({ title: 'Save system settings?', message: 'Changes take effect immediately for all users.', confirmLabel: 'Save' }))) return;

    setSaving(true);
    setSaveError(null);
    setSuccess(null);
    try {
      await settingsService.save(values);
      setSuccess('System settings saved.');
      await reload();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) setFieldErrors(e.fieldErrors());
      setSaveError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Title subtitle="Business Center configuration">System Settings</Title>
      <SuccessBanner message={success} />
      <ErrorBanner message={error ?? saveError} onRetry={error ? reload : undefined} />
      {loading && !data ? (
        <Loading />
      ) : data && data.length === 0 ? (
        <EmptyState title="No configurable settings" />
      ) : data ? (
        <Card>
          {data.map((setting) =>
            setting.type === 'boolean' ? (
              <Checkbox
                key={setting.key}
                label={setting.label}
                checked={values[setting.key] === '1' || values[setting.key] === 'true'}
                onChange={(v) => setValues((prev) => ({ ...prev, [setting.key]: v ? '1' : '0' }))}
              />
            ) : (
              <TextField
                key={setting.key}
                label={setting.label}
                value={values[setting.key] ?? ''}
                onChangeText={(v) => setValues((prev) => ({ ...prev, [setting.key]: v }))}
                keyboardType={setting.type === 'number' ? 'decimal-pad' : 'default'}
                multiline={setting.type === 'text'}
                hint={setting.description ?? undefined}
                error={fieldErrors[setting.key]}
              />
            ),
          )}
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>Every change is recorded in the audit log.</Text>
          <ButtonRow>
            <Button label="Save settings" onPress={save} loading={saving} />
          </ButtonRow>
        </Card>
      ) : null}
    </Screen>
  );
}

export default function SystemSettingsScreen() {
  return (
    <RoleGuard roles={['admin']}>
      <SystemSettings />
    </RoleGuard>
  );
}
