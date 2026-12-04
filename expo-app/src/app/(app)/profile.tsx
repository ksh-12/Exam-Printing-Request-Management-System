import { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { DropdownField, ErrorBanner, Screen, Title, Toggle, type Option } from '@/components/ui';
import { UserAvatar } from '@/components/UserAvatar';
import { pickAvatarImage } from '@/services/fileTransfer';
import { useAuth } from '@/context/AuthContext';
import { useApiData } from '@/hooks/useApiData';
import { ApiError, errorMessage } from '@/services/api';
import { authService } from '@/services/authService';
import { examService } from '@/services/examService';
import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';

const TITLES: Option[] = ['Prof.', 'Dr.', 'Engr.', 'Mr.', 'Ms.', 'Mrs.', 'Atty.'].map((t) => ({ label: t, value: t }));

/** Split a display name into title / first / last parts. */
function splitName(name: string): { title: string; first: string; last: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const title = TITLES.some((t) => t.value.toLowerCase() === parts[0]?.toLowerCase()) ? parts[0] : '';
  const rest = title ? parts.slice(1) : parts;
  return { title: title || 'Prof.', first: rest.slice(0, -1).join(' ') || rest[0] || '', last: rest.length > 1 ? rest[rest.length - 1] : '' };
}

function semesterOf(d: Date): string {
  const m = d.getMonth();
  const y = d.getFullYear();
  if (m >= 7) return `1st Sem ${y}–${String(y + 1).slice(2)}`;
  if (m <= 4) return `2nd Sem ${y - 1}–${String(y).slice(2)}`;
  return `Midyear ${y - 1}–${String(y).slice(2)}`;
}


function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value || '—'}</Text>
    </View>
  );
}

function CardHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <View style={styles.cardHead}>
      <Text style={styles.cardTitle}>{title}</Text>
      {right}
    </View>
  );
}

export default function ProfileScreen() {
  const { user, setUser } = useAuth();
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;
  const initial = splitName(user!.name);
  const [firstName, setFirstName] = useState(initial.first);
  const [lastName, setLastName] = useState(initial.last);
  const [title, setTitle] = useState(initial.title);
  const [email, setEmail] = useState(user!.email);
  const [mobile, setMobile] = useState(user!.phone ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [prefs, setPrefs] = useState({ revisions: true, approval: true, progress: true, emailCopy: false });
  const [photoBusy, setPhotoBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [photoMsg, setPhotoMsg] = useState<string | null>(null);

  const exams = useApiData(() => examService.list(), [], { key: 'exams:list' });

  const assignments = useMemo(() => {
    const rows = exams.data?.data ?? [];
    const groups = new Map<string, { subject: string; classes: Set<string>; students: number; term: string }>();
    rows.forEach((e) => {
      const g = groups.get(e.subject) ?? { subject: e.subject, classes: new Set<string>(), students: 0, term: e.examDate ? semesterOf(new Date(`${e.examDate}T00:00:00`)) : '—' };
      g.classes.add(`${e.program} ${e.section}`.trim());
      g.students += e.studentCount ?? 0;
      groups.set(e.subject, g);
    });
    return [...groups.values()].map((g) => ({ subject: g.subject, classes: [...g.classes].join(', '), students: g.students, term: g.term }));
  }, [exams.data, exams.loading]);

  const save = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const name = [title, firstName, lastName].filter(Boolean).join(' ').trim();
      const updated = await authService.updateProfile({ name, email: email.trim(), phone: mobile.trim(), department: user!.department ?? undefined, employee_id: user!.employee_id ?? undefined });
      setUser(updated);
      setSaved(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) setError(errorMessage(e));
      else setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const changePhoto = async (source: 'library' | 'camera') => {
    setError(null);
    setSaved(false);
    try {
      const file = await pickAvatarImage(source);
      if (!file) return;
      if (file.size && file.size > 5 * 1024 * 1024) {
        setError('The photo must be 5 MB or smaller.');
        return;
      }
      setPreview(file.uri);
      setPhotoBusy(true);
      setUser(await authService.uploadAvatar(file));
      setPhotoMsg('Profile photo updated.');
    } catch (e) {
      setPreview(null);
      setError(errorMessage(e));
    } finally {
      setPhotoBusy(false);
    }
  };

  const removePhoto = async () => {
    setError(null);
    setPhotoBusy(true);
    try {
      setPreview(null);
      setUser(await authService.removeAvatar());
      setPhotoMsg('Profile photo removed.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPhotoBusy(false);
    }
  };

  const memberSince = user!.created_at
    ? new Date(user!.created_at).toLocaleDateString('en-PH', { month: 'short', year: 'numeric' })
    : '—';

  return (
    <Screen>
      <Title subtitle="View and update your account information">My Profile</Title>
      <ErrorBanner message={error} />
      {saved ? <Text style={styles.savedMsg}>Profile updated.</Text> : null}
      {photoMsg ? <Text style={styles.savedMsg}>{photoMsg}</Text> : null}

      <View style={isWide ? styles.twoCol : undefined}>
        <View style={isWide ? styles.leftCol : undefined}>
          <View style={styles.card}>
            <View style={{ alignItems: 'center' }}>
              <View style={styles.avatarRing}>
                <UserAvatar userId={user!.id} name={user!.name} version={user!.avatar_version} size={96} color="#CDEED8" previewUri={preview} />
                {photoBusy ? (
                  <View style={styles.avatarBusy}>
                    <ActivityIndicator color="#fff" />
                  </View>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Upload profile photo"
                  disabled={photoBusy}
                  onPress={() => void changePhoto('library')}
                  style={({ pressed }) => [styles.cameraBtn, pressed && { opacity: 0.85 }]}
                >
                  <Ionicons name="camera" size={15} color="#fff" />
                </Pressable>
              </View>
              <View style={styles.photoActions}>
                <Pressable accessibilityRole="button" disabled={photoBusy} onPress={() => void changePhoto('library')} style={({ pressed }) => [styles.photoAction, pressed && styles.photoActionPressed]}>
                  <Ionicons name="cloud-upload-outline" size={13} color={colors.primaryDark} />
                  <Text style={styles.photoActionText}>{user!.avatar_version ? 'Change photo' : 'Upload photo'}</Text>
                </Pressable>
                {Platform.OS !== 'web' ? (
                  <Pressable accessibilityRole="button" disabled={photoBusy} onPress={() => void changePhoto('camera')} style={({ pressed }) => [styles.photoAction, pressed && styles.photoActionPressed]}>
                    <Ionicons name="camera-outline" size={13} color={colors.primaryDark} />
                    <Text style={styles.photoActionText}>Take photo</Text>
                  </Pressable>
                ) : null}
                {user!.avatar_version ? (
                  <Pressable accessibilityRole="button" disabled={photoBusy} onPress={() => void removePhoto()} style={({ pressed }) => [styles.photoAction, styles.photoActionDanger, pressed && styles.photoActionPressed]}>
                    <Ionicons name="trash-outline" size={13} color={colors.danger} />
                    <Text style={[styles.photoActionText, { color: colors.danger }]}>Remove</Text>
                  </Pressable>
                ) : null}
              </View>
              <Text style={styles.photoHint}>JPG, PNG or WEBP · up to 5 MB</Text>
              <Text style={styles.name}>{user!.name}</Text>
              <Text style={styles.meta}>
                {user!.employee_id ?? '—'} · {user!.department ?? '—'}
              </Text>
              <View style={styles.badgeRow}>
                <View style={[styles.badge, { backgroundColor: colors.purpleLight }]}>
                  <Text style={[styles.badgeText, { color: colors.purple }]}>Faculty</Text>
                </View>
                {user!.is_active !== false ? (
                  <View style={[styles.badge, { backgroundColor: colors.successLight }]}>
                    <Text style={[styles.badgeText, { color: colors.success }]}>Active</Text>
                  </View>
                ) : null}
              </View>
            </View>
            <InfoRow label="Email" value={user!.email} />
            <InfoRow label="Mobile" value={user!.phone ?? ''} />
            <InfoRow label="Member since" value={memberSince} />
            <Pressable accessibilityRole="button" onPress={() => router.navigate('/settings' as Href)} style={styles.passwordBtn}>
              <Ionicons name="key-outline" size={15} color={colors.text} />
              <Text style={styles.passwordBtnText}>Change password</Text>
            </Pressable>
          </View>
        </View>

        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.card}>
            <CardHeader
              title="Personal Information"
              right={
                <Pressable accessibilityRole="button" onPress={save} disabled={saving} style={({ pressed }) => [styles.saveBtn, (pressed || saving) && { opacity: 0.75 }]}>
                  <Ionicons name="save-outline" size={13} color="#fff" />
                  <Text style={styles.saveBtnText}>{saving ? 'Saving…' : 'Save changes'}</Text>
                </Pressable>
              }
            />
            <View style={styles.gridRow}>
              <View style={styles.gridField}>
                <Text style={styles.label}>First Name</Text>
                <TextInput value={firstName} onChangeText={setFirstName} style={styles.input} />
              </View>
              <View style={styles.gridField}>
                <Text style={styles.label}>Last Name</Text>
                <TextInput value={lastName} onChangeText={setLastName} style={styles.input} />
              </View>
              <View style={styles.gridField}>
                <DropdownField label="Title" options={TITLES} value={title} onChange={setTitle} />
              </View>
            </View>
            <View style={styles.gridRow}>
              <View style={styles.gridField}>
                <Text style={styles.label}>Email</Text>
                <TextInput value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" style={styles.input} />
              </View>
              <View style={styles.gridField}>
                <Text style={styles.label}>Mobile</Text>
                <TextInput value={mobile} onChangeText={setMobile} keyboardType="phone-pad" placeholder="+63 9xx xxx xxxx" placeholderTextColor={colors.textMuted} style={styles.input} />
              </View>
              <View style={styles.gridField}>
                <Text style={styles.label}>Department</Text>
                <View style={[styles.input, styles.readonlyInput]}>
                  <Text style={{ flex: 1, color: colors.textMuted, fontSize: 14 }} numberOfLines={1}>{user!.department ?? '—'}</Text>
                  <Ionicons name="lock-closed-outline" size={13} color={colors.textMuted} />
                </View>
              </View>
            </View>
          </View>

          <View style={styles.card}>
            <CardHeader title="Assigned Subjects & Classes" right={<Text style={styles.readOnlyNote}>Managed by Admin · read-only</Text>} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ minWidth: 560 }}>
                <View style={styles.tHead}>
                  <Text style={[styles.tHeadCell, { flex: 1.6 }]}>SUBJECT</Text>
                  <Text style={[styles.tHeadCell, { flex: 1.2 }]}>CLASSES</Text>
                  <Text style={styles.tHeadCell}>STUDENTS</Text>
                  <Text style={styles.tHeadCell}>TERM</Text>
                </View>
                {assignments.map((a) => (
                  <View key={a.subject} style={styles.tRow}>
                    <Text style={[styles.tCell, { flex: 1.6, fontWeight: '600' }]} numberOfLines={1}>{a.subject}</Text>
                    <Text style={[styles.tCell, { flex: 1.2 }]} numberOfLines={1}>{a.classes}</Text>
                    <Text style={styles.tCell}>{a.students}</Text>
                    <Text style={styles.tCell} numberOfLines={1}>{a.term}</Text>
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>

          <View style={styles.card}>
            <CardHeader title="Notification Preferences" />
            <View style={styles.prefGrid}>
              <View style={styles.prefItem}>
                <Toggle label="Revisions requested by Staff" value={prefs.revisions} onChange={(v) => setPrefs((p) => ({ ...p, revisions: v }))} />
              </View>
              <View style={styles.prefItem}>
                <Toggle label="Approval / rejection" value={prefs.approval} onChange={(v) => setPrefs((p) => ({ ...p, approval: v }))} />
              </View>
              <View style={styles.prefItem}>
                <Toggle label="Printing progress & completed jobs" value={prefs.progress} onChange={(v) => setPrefs((p) => ({ ...p, progress: v }))} />
              </View>
              <View style={styles.prefItem}>
                <Toggle label="Email copy of notifications" value={prefs.emailCopy} onChange={(v) => setPrefs((p) => ({ ...p, emailCopy: v }))} />
              </View>
            </View>
          </View>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  twoCol: { flexDirection: 'row', gap: spacing.lg, alignItems: 'flex-start' },
  leftCol: { width: 300, flexShrink: 0 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  avatarRing: {
    padding: 4,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: colors.primaryLight,
  },
  avatarBusy: {
    position: 'absolute',
    top: 4,
    left: 4,
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: 'rgba(11, 92, 52, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraBtn: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primary,
    borderWidth: 3,
    borderColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm, marginTop: spacing.md },
  photoAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    backgroundColor: colors.surface,
  },
  photoActionDanger: { borderColor: colors.dangerLight },
  photoActionPressed: { backgroundColor: colors.background },
  photoActionText: { fontSize: 12, fontWeight: '600', color: colors.primaryDark },
  photoHint: { fontSize: 10, color: colors.textMuted, marginTop: 6 },
  name: { fontSize: 17, fontWeight: '800', color: colors.text, marginTop: spacing.md },
  meta: { color: colors.textMuted, fontSize: 12, marginTop: 4, textAlign: 'center' },
  badgeRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  badge: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 3 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  infoLabel: { fontSize: 12, color: colors.textMuted },
  infoValue: { fontSize: 12, color: colors.text, fontWeight: '600' },
  passwordBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingVertical: 9,
    marginTop: spacing.md,
  },
  passwordBtnText: { fontSize: 13, fontWeight: '600', color: colors.text },
  cardHead: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md, gap: spacing.sm },
  cardTitle: { fontSize: 15, fontWeight: '700', color: colors.text, flex: 1 },
  saveBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: 7 },
  saveBtnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  gridRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  gridField: { flex: 1, minWidth: 160 },
  label: { fontSize: 12, fontWeight: '600', color: colors.textMuted, marginBottom: spacing.xs },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 14,
    marginBottom: spacing.md,
    outlineStyle: 'none',
  } as object,
  readonlyInput: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.background },
  readOnlyNote: { fontSize: 11, color: colors.textMuted },
  tHead: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 7, gap: spacing.sm },
  tHeadCell: { flex: 1, fontSize: 10, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.4 },
  tRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.border, gap: spacing.sm },
  tCell: { flex: 1, fontSize: 12, color: colors.text },
  prefGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  prefItem: { width: '50%', minWidth: 220, paddingVertical: spacing.xs },
  savedMsg: { color: colors.success, fontSize: 13, fontWeight: '600', marginBottom: spacing.sm },
});
