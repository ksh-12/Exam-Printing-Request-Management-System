import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, ImageBackground, Platform, StyleSheet, View } from 'react-native';

import { colors } from '@/theme';

const logo = require('../../assets/images/minsu-logo.png');
const campus = require('../../assets/images/campus-bg.jpg');

const useNativeDriver = Platform.OS !== 'web';
const MIN_DURATION = 2600;
const LOGO_SIZE = 150;
const PROGRESS_WIDTH = 160;

/**
 * Branded intro shown over the app on launch. Plays for at least MIN_DURATION,
 * waits until `ready` (fonts loaded), then fades out and calls onFinish.
 */
export function SplashAnimation({ ready, onFinish }: { ready: boolean; onFinish: () => void }) {
  const [minElapsed, setMinElapsed] = useState(false);
  const exiting = useRef(false);

  const logoIn = useRef(new Animated.Value(0)).current;
  const ring1 = useRef(new Animated.Value(0)).current;
  const ring2 = useRef(new Animated.Value(0)).current;
  const kicker = useRef(new Animated.Value(0)).current;
  const title = useRef(new Animated.Value(0)).current;
  const bar = useRef(new Animated.Value(0)).current;
  const footer = useRef(new Animated.Value(0)).current;
  const progress = useRef(new Animated.Value(0)).current;
  const exit = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let cancelled = false;
    const timing = (value: Animated.Value, duration: number, delay = 0, easing = Easing.out(Easing.cubic)) =>
      Animated.timing(value, { toValue: 1, duration, delay, easing, useNativeDriver });
    const pulse = (value: Animated.Value) =>
      Animated.loop(Animated.timing(value, { toValue: 1, duration: 2200, easing: Easing.out(Easing.quad), useNativeDriver }));

    const intro = Animated.parallel([
      Animated.spring(logoIn, { toValue: 1, friction: 7, tension: 40, useNativeDriver }),
      Animated.sequence([Animated.delay(500), pulse(ring1)]),
      Animated.sequence([Animated.delay(1600), pulse(ring2)]),
      timing(kicker, 600, 650),
      timing(title, 650, 850),
      timing(bar, 600, 1150),
      timing(footer, 600, 1350),
      Animated.timing(progress, { toValue: 1, duration: MIN_DURATION - 200, easing: Easing.inOut(Easing.quad), useNativeDriver }),
    ]);

    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduceMotion) => {
        if (cancelled) return;
        if (reduceMotion) {
          [logoIn, kicker, title, bar, footer, progress].forEach((v) => v.setValue(1));
        } else {
          intro.start();
        }
      });

    const timer = setTimeout(() => setMinElapsed(true), MIN_DURATION);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      intro.stop();
    };
  }, [logoIn, ring1, ring2, kicker, title, bar, footer, progress]);

  useEffect(() => {
    if (!ready || !minElapsed || exiting.current) return;
    exiting.current = true;
    Animated.timing(exit, { toValue: 1, duration: 550, easing: Easing.inOut(Easing.cubic), useNativeDriver }).start(() => onFinish());
  }, [ready, minElapsed, exit, onFinish]);

  const rise = (value: Animated.Value, distance = 18) => ({
    opacity: value,
    transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }],
  });

  const ringStyle = (value: Animated.Value) => ({
    opacity: value.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.55, 0] }),
    transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.9, 2.1] }) }],
  });

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLabel="Mindoro State University Exam Printing Request Management System"
      style={[StyleSheet.absoluteFill, styles.root, { opacity: exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}
    >
      <ImageBackground source={campus} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={3}>
        <View style={styles.overlay} />
      </ImageBackground>

      <Animated.View
        style={[
          styles.content,
          { transform: [{ scale: exit.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }] },
        ]}
      >
        <View style={styles.logoWrap}>
          <Animated.View style={[styles.ring, ringStyle(ring1)]} />
          <Animated.View style={[styles.ring, ringStyle(ring2)]} />
          <Animated.View
            style={[
              styles.logoCircle,
              {
                opacity: logoIn.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
                transform: [
                  { scale: logoIn.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) },
                  { rotate: logoIn.interpolate({ inputRange: [0, 1], outputRange: ['-120deg', '0deg'] }) },
                ],
              },
            ]}
          >
            <Image source={logo} style={styles.logo} resizeMode="contain" />
          </Animated.View>
        </View>

        <Animated.Text style={[styles.kicker, rise(kicker, 12)]}>MINDORO STATE UNIVERSITY</Animated.Text>
        <Animated.Text style={[styles.title, rise(title)]}>Exam Printing Request{'\n'}Management System</Animated.Text>
        <Animated.View style={[styles.goldBar, { opacity: bar, transform: [{ scaleX: bar }] }]} />
        <Animated.Text style={[styles.subtitle, rise(footer, 10)]}>with Exam Checker</Animated.Text>
      </Animated.View>

      <Animated.View style={[styles.bottom, { opacity: footer }]}>
        <View style={styles.progressTrack}>
          <Animated.View
            style={[
              styles.progressFill,
              { transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-PROGRESS_WIDTH, 0] }) }] },
            ]}
          />
        </View>
        <Animated.Text style={styles.footer}>Business Center · Bongabong Campus</Animated.Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 1000, elevation: 1000, backgroundColor: colors.sidebarDark },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(7, 69, 38, 0.88)' },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  logoWrap: { width: LOGO_SIZE + 24, height: LOGO_SIZE + 24, alignItems: 'center', justifyContent: 'center', marginBottom: 28 },
  ring: {
    position: 'absolute',
    width: LOGO_SIZE + 12,
    height: LOGO_SIZE + 12,
    borderRadius: (LOGO_SIZE + 12) / 2,
    borderWidth: 2,
    borderColor: colors.accent,
  },
  logoCircle: {
    width: LOGO_SIZE + 12,
    height: LOGO_SIZE + 12,
    borderRadius: (LOGO_SIZE + 12) / 2,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.accent,
    shadowOpacity: 0.55,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 0 },
    elevation: 12,
  },
  logo: { width: LOGO_SIZE, height: LOGO_SIZE },
  kicker: { color: colors.accent, fontSize: 13, fontWeight: '700', letterSpacing: 3, marginBottom: 10, textAlign: 'center' },
  title: { color: '#FFFFFF', fontSize: 24, lineHeight: 32, fontWeight: '700', textAlign: 'center' },
  goldBar: { width: 64, height: 4, borderRadius: 2, backgroundColor: colors.accent, marginTop: 16, marginBottom: 12 },
  subtitle: { color: colors.sidebarText, fontSize: 14, letterSpacing: 0.5, textAlign: 'center' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 48, alignItems: 'center' },
  progressTrack: {
    width: PROGRESS_WIDTH,
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.18)',
    marginBottom: 14,
  },
  progressFill: { width: PROGRESS_WIDTH, height: 3, borderRadius: 2, backgroundColor: colors.accent },
  footer: { color: 'rgba(255,255,255,0.7)', fontSize: 12, letterSpacing: 0.5 },
});
