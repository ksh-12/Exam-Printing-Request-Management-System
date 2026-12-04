import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { colors, radius, spacing } from '@/theme';
import { Button } from './ui';

type ConfirmOptions = {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** When set, the dialog shows a text input and resolves with its value. */
  input?: { label: string; placeholder?: string; required?: boolean; multiline?: boolean };
};

type ConfirmResult = { confirmed: boolean; value: string };

type DialogContextValue = {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  prompt: (options: ConfirmOptions & { input: NonNullable<ConfirmOptions['input']> }) => Promise<string | null>;
};

const DialogContext = createContext<DialogContextValue | null>(null);

export function DialogProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const resolver = useRef<((result: ConfirmResult) => void) | null>(null);

  const open = useCallback((next: ConfirmOptions) => {
    setValue('');
    setError(null);
    setOptions(next);
    return new Promise<ConfirmResult>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = (confirmed: boolean) => {
    if (confirmed && options?.input?.required && !value.trim()) {
      setError(`${options.input.label} is required.`);
      return;
    }
    resolver.current?.({ confirmed, value: value.trim() });
    resolver.current = null;
    setOptions(null);
  };

  const contextValue: DialogContextValue = {
    confirm: async (o) => (await open(o)).confirmed,
    prompt: async (o) => {
      const result = await open(o);
      return result.confirmed ? result.value : null;
    },
  };

  return (
    <DialogContext.Provider value={contextValue}>
      {children}
      {options ? (
      <Modal transparent visible animationType="fade" onRequestClose={() => close(false)}>
        <Pressable style={styles.backdrop} onPress={() => close(false)}>
          <Pressable style={styles.dialog} onPress={() => undefined}>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={styles.title}>{options?.title}</Text>
              {options?.message ? <Text style={styles.message}>{options.message}</Text> : null}
              {options?.input ? (
                <View style={{ marginTop: spacing.md }}>
                  <Text style={styles.label}>{options.input.label}</Text>
                  <TextInput
                    value={value}
                    onChangeText={setValue}
                    placeholder={options.input.placeholder}
                    placeholderTextColor={colors.textMuted}
                    multiline={options.input.multiline}
                    style={[styles.input, options.input.multiline && { minHeight: 90, textAlignVertical: 'top' }]}
                  />
                  {error ? <Text style={{ color: colors.danger, marginTop: spacing.xs }}>{error}</Text> : null}
                </View>
              ) : null}
              <View style={styles.actions}>
                <Button label={options?.cancelLabel ?? 'Cancel'} variant="secondary" onPress={() => close(false)} />
                <Button
                  label={options?.confirmLabel ?? 'Confirm'}
                  variant={options?.destructive ? 'danger' : 'primary'}
                  onPress={() => close(true)}
                />
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
      ) : null}
    </DialogContext.Provider>
  );
}

export function useDialog(): DialogContextValue {
  const context = useContext(DialogContext);
  if (!context) throw new Error('useDialog must be used inside DialogProvider');
  return context;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: spacing.lg },
  dialog: { width: '100%', maxWidth: 460, maxHeight: '85%', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.xl },
  title: { fontSize: 18, fontWeight: '700', color: colors.text },
  message: { marginTop: spacing.sm, color: colors.textMuted, lineHeight: 20 },
  label: { fontWeight: '600', color: colors.text, marginBottom: spacing.xs },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: spacing.md,
    color: colors.text,
    fontSize: 15,
  },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.xl },
});
