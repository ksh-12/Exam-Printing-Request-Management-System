import React, { useState } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Platform, StyleSheet, Text, TextInput, View, type StyleProp, type TextStyle } from 'react-native';
import { useFonts, Poppins_400Regular, Poppins_500Medium, Poppins_600SemiBold, Poppins_700Bold } from '@expo-google-fonts/poppins';

import { DialogProvider } from '@/components/Dialog';
import { SplashAnimation } from '@/components/SplashAnimation';
import { Loading } from '@/components/ui';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { NotificationProvider } from '@/context/NotificationContext';

/** On web the real Poppins weights come from Google Fonts; native uses the bundled 400 file. */
const BASE_FONT = Platform.select({ web: "'Poppins', sans-serif", default: 'Poppins_400Regular' })!;

let fontApplied = false;
/**
 * Poppins applied app-wide. Text/TextInput renders are wrapped so the family
 * is merged *under* each element's own props.style — explicit fonts (e.g.
 * icon glyphs, monospace) still win. On web a CSS rule also overrides
 * react-native-web's "System" stack for any element without an inline
 * font-family, and the Google Fonts stylesheet supplies the real weights.
 * Runs once, after the bundled font is loaded.
 */
function applyDefaultFont() {
  if (fontApplied) return;
  fontApplied = true;
  for (const Component of [Text, TextInput]) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const C = Component as any;
    const oldRender = C.render;
    C.render = function render(this: unknown, props: { style?: StyleProp<TextStyle> } | null, ref: unknown) {
      const nextProps = { ...props, style: StyleSheet.flatten([{ fontFamily: BASE_FONT }, props?.style]) };
      return oldRender.call(this, nextProps, ref);
    };
  }
  if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.getElementById('poppins-fonts')) {
    const link = document.createElement('link');
    link.id = 'poppins-fonts';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap';
    document.head.appendChild(link);
    const rule = document.createElement('style');
    rule.textContent =
      `body { font-family: ${BASE_FONT}; } ` +
      'div:not([style*="font-family"]), span:not([style*="font-family"]), ' +
      'input:not([style*="font-family"]), textarea:not([style*="font-family"]), ' +
      `button:not([style*="font-family"]), a:not([style*="font-family"]) { font-family: ${BASE_FONT}; }`;
    document.head.appendChild(rule);
  }
}

function RootNavigator() {
  const { user, isLoading } = useAuth();

  if (isLoading) return <Loading label="Checking session..." />;

  return (
    <Stack screenOptions={{ headerShown: false }}>
      {/* Signed-out users go to /login; signed-in users leaving auth screens go to the dashboard. */}
      <Stack.Protected guard={!!user} redirectTo="/login">
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={!user} redirectTo="/">
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
  });

  const [splashDone, setSplashDone] = useState(false);
  const fontsReady = fontsLoaded || !!fontError;
  if (fontsReady) applyDefaultFont();

  return (
    <View style={{ flex: 1 }}>
      {fontsReady ? (
        <SafeAreaProvider>
          <AuthProvider>
            <NotificationProvider>
              <DialogProvider>
                <StatusBar style="light" />
                <RootNavigator />
              </DialogProvider>
            </NotificationProvider>
          </AuthProvider>
        </SafeAreaProvider>
      ) : (
        <Loading label="Loading..." />
      )}
      {splashDone ? null : <SplashAnimation ready={fontsReady} onFinish={() => setSplashDone(true)} />}
    </View>
  );
}
