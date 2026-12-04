import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  ImageBackground,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type TextInputProps,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, spacing, WIDE_BREAKPOINT } from '@/theme';

const logo = require('../../assets/images/minsu-logo.png');
const campus = require('../../assets/images/campus-bg.jpg');

export const AUTH_TEAL = '#00A3B8';
const TITLE_COLOR = '#2B2A5C';

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function InfoPanel() {
  const now = useNow();
  return (
    <View style={styles.infoPanel}>
      <View style={styles.infoTop}>
        <Text style={styles.infoKicker}>MINDORO STATE UNIVERSITY</Text>
        <Text style={styles.infoTitle}>Exam Printing Request Management System</Text>
        <Text style={styles.infoTitleSub}>with Exam Checker</Text>
        <View style={styles.goldBar} />
      </View>
      <View style={styles.dateBlock}>
        <Text style={styles.dateWeekday}>{now.toLocaleDateString('en-PH', { weekday: 'long' })}</Text>
        <Text style={styles.dateFull}>{now.toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' })}</Text>
        <Text style={styles.dateTime}>{now.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</Text>
      </View>
      <Text style={styles.infoFooter}>Business Center · Bongabong Campus</Text>
    </View>
  );
}

/** Text input with a leading icon, styled like the MinSU enrollment portal login. */
export function IconField({
  icon,
  label,
  error,
  secure,
  ...props
}: TextInputProps & { icon: keyof typeof Ionicons.glyphMap; label: string; error?: string; secure?: boolean }) {
  const [visible, setVisible] = useState(false);
  return (
    <View style={{ marginBottom: spacing.md }}>
      <View style={[styles.inputRow, error ? { borderColor: colors.danger, borderWidth: 1.5 } : null]}>
        <Ionicons name={icon} size={18} color="#8A94A6" style={{ width: 26 }} />
        <TextInput
          accessibilityLabel={label}
          placeholder={label}
          placeholderTextColor="#9AA3B2"
          secureTextEntry={secure && !visible}
          style={[styles.input, secure && { paddingRight: 36 }]}
          {...props}
        />
        {secure ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={visible ? 'Hide password' : 'Show password'}
            onPress={() => setVisible((v) => !v)}
            hitSlop={8}
            style={styles.eyeBtn}
          >
            <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={19} color="#8A94A6" />
          </Pressable>
        ) : null}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export function AuthButton({ label, onPress, loading }: { label: string; onPress: () => void; loading?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={loading}
      style={({ pressed }) => [styles.button, (pressed || loading) && { opacity: 0.8 }]}
    >
      {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{label}</Text>}
    </Pressable>
  );
}

/** Branded authentication layout: campus photo, white info panel, and a translucent form panel. */
export function AuthCard({ title, subtitle, children, hideTitleOnMobile }: { title: string; subtitle?: string; children: ReactNode; hideTitleOnMobile?: boolean }) {
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;

  return (
    <ImageBackground source={campus} style={styles.background} imageStyle={styles.backgroundImage} resizeMode="cover">
      <View style={[styles.overlay, !isWide && styles.overlayMobile]} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={[styles.card, isWide ? styles.cardWide : styles.cardMobile]}>
            {isWide ? <InfoPanel /> : null}

            <View style={[styles.formPanel, isWide && styles.formPanelWide]}>
              <View style={styles.logoWrap}>
                <Image source={logo} style={isWide ? styles.logo : styles.logoMobile} resizeMode="contain" accessibilityLabel="Mindoro State University seal" />
              </View>
              {isWide ? (
                <>
                  <Text style={styles.university}>Mindoro State University</Text>
                  <Text style={styles.office}>Business Center</Text>
                </>
              ) : (
                <Text style={styles.universityMobile}>{'Mindoro State University\nBongabong Campus'}</Text>
              )}
              {isWide || !hideTitleOnMobile ? <Text style={styles.formTitle}>{title}</Text> : <View style={{ height: spacing.lg }} />}
              {subtitle ? <Text style={styles.formSubtitle}>{subtitle}</Text> : null}
              <View style={[styles.formBody, !isWide && styles.formBodyMobile]}>{children}</View>
            </View>
          </View>
          <Text style={styles.footer}>© {new Date().getFullYear()} Mindoro State University</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  background: { flex: 1, width: '100%', height: '100%', backgroundColor: '#0B5A2A' },
  backgroundImage: { width: '100%', height: '100%' },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 90, 40, 0.38)' },
  overlayMobile: { backgroundColor: 'rgba(205, 232, 214, 0.80)' },
  cardMobile: { backgroundColor: 'transparent', borderRadius: 0, shadowOpacity: 0, elevation: 0, alignSelf: 'center' },
  formBody: { width: '100%' },
  formBodyMobile: { maxWidth: 300, alignSelf: 'center' },
  logoMobile: { width: 150, height: 150 },
  universityMobile: { fontSize: 28, fontWeight: '800', color: TITLE_COLOR, textAlign: 'center', lineHeight: 38 },
  container: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.lg },

  card: {
    width: '100%',
    maxWidth: 440,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.88)',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  cardWide: { flexDirection: 'row', maxWidth: 1060, minHeight: 480, backgroundColor: 'transparent' },

  infoPanel: { flex: 1.25, backgroundColor: '#fff', padding: 44, justifyContent: 'space-between' },
  infoTop: {},
  infoKicker: { fontSize: 12, fontWeight: '700', letterSpacing: 2.5, color: colors.primary, marginBottom: 10 },
  infoTitle: { fontSize: 28, fontWeight: '800', color: TITLE_COLOR, lineHeight: 36 },
  infoTitleSub: { fontSize: 18, fontWeight: '600', color: '#6B7280', marginTop: 2 },
  goldBar: { width: 64, height: 4, borderRadius: 2, backgroundColor: colors.accent, marginTop: 18 },
  dateBlock: { borderLeftWidth: 4, borderLeftColor: colors.primary, paddingLeft: 18, marginVertical: 24 },
  dateWeekday: { fontSize: 13, fontWeight: '700', letterSpacing: 2, color: '#6B7280', textTransform: 'uppercase' },
  dateFull: { fontSize: 30, fontWeight: '800', color: '#1F2937', marginTop: 2 },
  dateTime: { fontSize: 22, fontWeight: '600', color: colors.primary, marginTop: 4, fontVariant: ['tabular-nums'] },
  infoFooter: { fontSize: 12, color: '#9CA3AF', borderTopWidth: 1, borderTopColor: '#E5E7EB', paddingTop: 12 },

  formPanel: { padding: spacing.xl, alignItems: 'center' },
  formPanelWide: { flex: 1, paddingHorizontal: 36, paddingVertical: 32, backgroundColor: 'rgba(255,255,255,0.72)', justifyContent: 'center' },
  logoWrap: { marginBottom: spacing.sm },
  logo: { width: 104, height: 104 },
  university: { fontSize: 24, fontWeight: '800', color: TITLE_COLOR, textAlign: 'center' },
  office: { fontSize: 12, fontWeight: '700', letterSpacing: 3, color: colors.primary, textTransform: 'uppercase', marginTop: 2 },
  formTitle: { fontSize: 15, fontWeight: '700', color: '#374151', marginTop: spacing.lg, alignSelf: 'flex-start' },
  formSubtitle: { color: '#6B7280', fontSize: 12, alignSelf: 'flex-start', marginBottom: spacing.md },

  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: 14,
    height: 46,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  input: { flex: 1, minWidth: 0, height: '100%', fontSize: 14, color: '#1F2937', outlineStyle: 'none' } as object,
  // Absolutely pinned inside the row — flex can push it past the box edge on
  // some Android WebViews where <input> won't shrink below its intrinsic width.
  eyeBtn: { position: 'absolute', right: 12, height: '100%', justifyContent: 'center' },
  error: { color: colors.danger, fontSize: 12, marginTop: 4 },
  button: { height: 34, borderRadius: 4, backgroundColor: AUTH_TEAL, alignItems: 'center', justifyContent: 'center', marginTop: spacing.xs },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  footer: { color: 'rgba(30,60,40,0.7)', fontSize: 12, marginTop: spacing.lg },
});
