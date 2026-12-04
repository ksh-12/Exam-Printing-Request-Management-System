import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { pickPdf, validateUploadSize } from '@/services/fileTransfer';
import type { PickedFile } from '@/services/types';
import { colors, radius, spacing } from '@/theme';
import { formatBytes } from '@/utils/format';
import { Button } from './ui';

/** Selected-file preview: thumbnail for images, document card for PDFs. */
export function FilePreview({ file, onRemove }: { file: PickedFile; onRemove?: () => void }) {
  const isImage = file.mimeType.startsWith('image/');
  return (
    <View style={styles.preview}>
      {isImage ? (
        <Image source={{ uri: file.uri }} style={styles.thumb} resizeMode="cover" />
      ) : (
        <View style={[styles.thumb, styles.docThumb]}>
          <Text style={{ color: colors.danger, fontWeight: '700' }}>PDF</Text>
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '600', color: colors.text }} numberOfLines={2}>
          {file.name}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
          {file.mimeType}
          {file.size ? ` · ${formatBytes(file.size)}` : ''}
        </Text>
      </View>
      {onRemove ? <Button label="Remove" variant="ghost" compact onPress={onRemove} /> : null}
    </View>
  );
}

export function FilePickerField({
  label,
  file,
  onChange,
  existingName,
  required,
  error,
}: {
  label: string;
  file: PickedFile | null;
  onChange: (file: PickedFile | null) => void;
  existingName?: string | null;
  required?: boolean;
  error?: string;
}) {
  const [localError, setLocalError] = useState<string | null>(null);

  const choose = async () => {
    setLocalError(null);
    try {
      const picked = await pickPdf();
      if (!picked) return;
      if (!picked.mimeType.includes('pdf') && !picked.name.toLowerCase().endsWith('.pdf')) {
        setLocalError('Only PDF files are accepted.');
        return;
      }
      const sizeError = validateUploadSize(picked);
      if (sizeError) {
        setLocalError(sizeError);
        return;
      }
      onChange(picked);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : 'Could not open the file picker.');
    }
  };

  const shownError = localError ?? error;

  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={{ color: colors.danger }}> *</Text> : null}
      </Text>
      {file ? (
        <FilePreview file={file} onRemove={() => onChange(null)} />
      ) : existingName ? (
        <Text style={{ color: colors.textMuted, marginBottom: spacing.xs }}>Current file: {existingName}</Text>
      ) : null}
      <View style={{ flexDirection: 'row' }}>
        <Button label={file || existingName ? 'Replace PDF' : 'Choose PDF'} variant="secondary" compact onPress={choose} />
      </View>
      {shownError ? <Text style={{ color: colors.danger, marginTop: spacing.xs, fontSize: 13 }}>{shownError}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { marginBottom: spacing.xs, color: colors.text, fontWeight: '600' },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: spacing.sm,
    marginBottom: spacing.sm,
    backgroundColor: colors.surface,
  },
  thumb: { width: 56, height: 56, borderRadius: radius.sm, backgroundColor: colors.background },
  docThumb: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
});
