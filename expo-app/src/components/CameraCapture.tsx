import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Image, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImageManipulator from 'expo-image-manipulator';
import jpeg from 'jpeg-js';
import { Ionicons } from '@expo/vector-icons';

import type { PickedFile } from '@/services/types';
import { shrinkImage } from '@/services/fileTransfer';
import { colors, spacing } from '@/theme';
import { Button, ButtonRow } from './ui';

const MAX_PAGES = 5;

/**
 * Quality gate for captures (web only): draws the photo to a small canvas and
 * rejects frames that are too dark (camera covered/blocked) or too blurry
 * (no usable edges). Returns the reason to show, or null when acceptable.
 */
async function validatePhoto(uri: string): Promise<string | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('unreadable image'));
      el.src = uri;
    });
    const w = 320;
    const h = Math.max(1, Math.round((img.height / img.width) * w) || w);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;

    const lum = (i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    let sum = 0;
    let grad = 0;
    let n = 0;
    for (let y = 0; y < h - 1; y += 1) {
      for (let x = 0; x < w - 1; x += 1) {
        const l = lum((y * w + x) * 4);
        grad += Math.abs(l - lum((y * w + x + 1) * 4)) + Math.abs(l - lum(((y + 1) * w + x) * 4));
        sum += l;
        n += 1;
      }
    }
    const mean = sum / n;
    const energy = grad / n;
    if (mean < 30) return 'The photo is too dark — check that the camera is not covered and there is enough light.';
    if (energy < 2) return 'The photo looks blurry or empty — hold the camera steady and move closer to the sheet.';
    return null;
  } catch {
    return null;
  }
}

/**
 * Stability gate (web only): compares two live frames ~280ms apart and
 * rejects the capture while the camera is still moving noticeably.
 */
async function checkSteady(): Promise<string | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  try {
    const video = document.querySelector('video');
    if (!video || !video.videoWidth) return null;

    const grab = () => {
      const w = 160;
      const h = Math.max(1, Math.round((video.videoHeight / video.videoWidth) * w) || w);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, w, h);
      return ctx.getImageData(0, 0, w, h).data;
    };

    const lumOf = (px: Uint8ClampedArray, i: number) => 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    const a = grab();
    if (!a) return null;
    await new Promise((r) => setTimeout(r, 280));
    const b = grab();
    if (!b) return null;

    let diff = 0;
    let n = 0;
    for (let i = 0; i < a.length; i += 4) {
      diff += Math.abs(lumOf(a, i) - lumOf(b, i));
      n += 1;
    }
    if (diff / n > 8) return 'The camera is moving — hold it steady and move a little closer to the sheet.';
    return null;
  } catch {
    return null;
  }
}

type Pt = { x: number; y: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Default crop quad when edge detection can't run or finds nothing. */
function insetQuad(iw: number, ih: number, inset = 0.06): Pt[] {
  const dx = iw * inset;
  const dy = ih * inset;
  return [{ x: dx, y: dy }, { x: iw - dx, y: dy }, { x: iw - dx, y: ih - dy }, { x: dx, y: ih - dy }];
}

/**
 * Shared edge detector: the printed sheet is much brighter than the table
 * around it, so thresholding bright pixels and taking the diagonal extremes
 * approximates the page's four corners. `d` is RGBA pixels of a small probe
 * image (w×h); the quad is returned in the original image's iw×ih pixels.
 */
function quadFromPixels(d: Uint8Array | Uint8ClampedArray, w: number, h: number, iw: number, ih: number): Pt[] | null {
  const luma = new Float32Array(w * h);
  let sum = 0;
  let hi = 0;
  for (let i = 0; i < w * h; i += 1) {
    const l = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    luma[i] = l;
    sum += l;
    if (l > hi) hi = l;
  }
  const threshold = sum / (w * h) + (hi - sum / (w * h)) * 0.35;

  // Among bright pixels, the extremes of (x+y) and (y-x) sit at the corners.
  let minSum = Infinity; let maxSum = -Infinity; let minDiff = Infinity; let maxDiff = -Infinity;
  const quad = [0, 0, 0, 0].map(() => ({ x: 0, y: 0 }));
  let found = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (luma[y * w + x] < threshold) continue;
      found += 1;
      const s = x + y;
      const df = y - x;
      if (s < minSum) { minSum = s; quad[0] = { x, y }; }
      if (df < minDiff) { minDiff = df; quad[1] = { x, y }; }
      if (s > maxSum) { maxSum = s; quad[2] = { x, y }; }
      if (df > maxDiff) { maxDiff = df; quad[3] = { x, y }; }
    }
  }
  // Give up when the "page" is implausibly small or huge — probably noise.
  if (found < w * h * 0.05 || found > w * h * 0.95) return null;
  const sx = iw / w;
  const sy = ih / h;
  return quad.map((p) => ({ x: clamp(p.x * sx, 0, iw), y: clamp(p.y * sy, 0, ih) }));
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function b64ToBytes(b64: string): Uint8Array {
  const out = new Uint8Array(Math.floor((b64.length * 3) / 4) + 3);
  let acc = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < b64.length; i += 1) {
    const v = B64_CHARS.indexOf(b64[i]);
    if (v < 0) continue;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o] = (acc >>> bits) & 0xff;
      o += 1;
    }
  }
  return out.subarray(0, o);
}

/**
 * Best-effort document-edge detection. Web uses a canvas; the app decodes a
 * small JPEG probe with jpeg-js (no native canvas needed). Returns null on
 * failure — the caller falls back to an inset quad the user can adjust.
 */
async function detectQuad(uri: string, iw: number, ih: number): Promise<Pt[] | null> {
  try {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new window.Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('unreadable image'));
        el.src = uri;
      });
      const w = 240;
      const h = Math.max(1, Math.round((ih / iw) * w));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, w, h);
      const d = ctx.getImageData(0, 0, w, h);
      return quadFromPixels(d.data, w, h, iw, ih);
    }

    // Native: downscale to a 240px probe and decode the JPEG bytes in JS.
    const probe = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 240 } }],
      { format: ImageManipulator.SaveFormat.JPEG, base64: true, compress: 0.7 },
    );
    if (!probe.base64) return null;
    const decoded = jpeg.decode(b64ToBytes(probe.base64), { useTArray: true, maxMemoryUsageInMB: 64 });
    if (!decoded?.data || !decoded.width || !decoded.height) return null;
    return quadFromPixels(decoded.data as Uint8Array, decoded.width, decoded.height, iw, ih);
  } catch {
    return null;
  }
}

/**
 * Web camera tuning: expo-camera never asks for a resolution, so browsers
 * often hand back a low default feed (640×480) — too blurry for the OMR.
 * Once the camera is ready we read the track's capabilities and push the
 * best the hardware offers: ~1080p resolution, continuous autofocus when
 * supported (single-shot as the fallback for fixed/single-shot sensors).
 */
async function tuneWebCamera() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  try {
    const video = document.querySelector('video');
    const stream = video?.srcObject;
    const track = stream instanceof MediaStream ? stream.getVideoTracks()[0] : null;
    if (!track?.getCapabilities || !track.applyConstraints) return;
    const caps = track.getCapabilities() as MediaTrackCapabilities & { focusMode?: string[] };
    const advanced: Record<string, unknown> = {};

    // Highest sensible resolution — sharp enough for the printed bubbles
    // without pushing 4K through the preview.
    if (caps.width?.max) advanced.width = { ideal: Math.min(caps.width.max, 1920) };
    if (caps.height?.max) advanced.height = { ideal: Math.min(caps.height.max, 1920) };

    // Focus mode from what the sensor actually supports.
    if (caps.focusMode?.includes('continuous')) advanced.focusMode = 'continuous';
    else if (caps.focusMode?.includes('single-shot')) advanced.focusMode = 'single-shot';

    if (Object.keys(advanced).length > 0) {
      await track.applyConstraints({ advanced: [advanced as MediaTrackConstraintSet] });
    }
  } catch {
    // Camera doesn't support tuning — keep the default feed.
  }
}

/**
 * Map a point in video-frame pixels to on-screen pixels, honouring the video
 * element's object-fit (expo-camera renders cover on web).
 */
function videoToScreen(video: HTMLVideoElement, p: Pt): Pt {
  const rect = video.getBoundingClientRect();
  const cover = Math.max(rect.width / video.videoWidth, rect.height / video.videoHeight);
  const contain = Math.min(rect.width / video.videoWidth, rect.height / video.videoHeight);
  const fit = typeof getComputedStyle === 'function' ? getComputedStyle(video).objectFit : 'cover';
  const s = fit === 'contain' || fit === 'scale-down' ? contain : cover;
  const ox = rect.left + (rect.width - video.videoWidth * s) / 2;
  const oy = rect.top + (rect.height - video.videoHeight * s) / 2;
  return { x: ox + p.x * s, y: oy + p.y * s };
}

/**
 * Live sheet indicator (web): samples the camera feed every ~320ms and runs
 * the same corner detector used after capture, so the green outline on the
 * viewfinder reflects what the crop screen will actually find. The quad is
 * smoothed against the previous frame to stop it jittering; it lingers up to
 * ~800ms through detection dropouts before hiding.
 */
function useLiveQuad(active: boolean): { pts: Pt[]; locked: boolean; stable: boolean; progress: number } | null {
  const [quad, setQuad] = useState<{ pts: Pt[]; locked: boolean; stable: boolean; progress: number } | null>(null);
  const last = useRef<Pt[] | null>(null);
  const lastSeen = useRef(0);
  const streak = useRef(0);

  useEffect(() => {
    if (!active || Platform.OS !== 'web' || typeof document === 'undefined') {
      setQuad(null);
      last.current = null;
      streak.current = 0;
      return undefined;
    }
    let alive = true;
    const tick = () => {
      try {
        const video = document.querySelector('video');
        if (!video || !video.videoWidth) return;
        const w = 200;
        const h = Math.max(1, Math.round((video.videoHeight / video.videoWidth) * w));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, w, h);
        const found = quadFromPixels(ctx.getImageData(0, 0, w, h).data, w, h, video.videoWidth, video.videoHeight);
        if (found) {
          streak.current += 1;
          last.current = last.current
            ? found.map((p, i) => ({ x: last.current![i].x * 0.65 + p.x * 0.35, y: last.current![i].y * 0.65 + p.y * 0.35 }))
            : found;
          lastSeen.current = Date.now();
        } else {
          streak.current = 0;
        }
        const locked = found !== null;
        const show = last.current && Date.now() - lastSeen.current < 800;
        const progress = Math.min(streak.current, 4) / 4;
        if (alive) setQuad(show ? { pts: last.current!.map((p) => videoToScreen(video, p)), locked, stable: streak.current >= 3, progress } : null);
      } catch {
        // Frame grab failed — keep the last known quad state.
      }
    };
    const timer = setInterval(tick, 320);
    return () => { alive = false; clearInterval(timer); };
  }, [active]);

  return quad;
}

const QUAD_ARM = 30;

/**
 * CamScanner-style framing aids: the area outside the guide is dimmed so the
 * scan zone pops, the corner brackets breathe gently while searching (and
 * dim once the live quad takes over), and a faint dashed frame marks the
 * ideal sheet boundary.
 */
function GuideOverlay({ searching }: { searching: boolean }) {
  const breathe = useRef(new Animated.Value(0.6)).current;

  useEffect(() => {
    if (!searching) {
      Animated.timing(breathe, { toValue: 0.28, duration: 350, useNativeDriver: Platform.OS !== 'web' }).start();
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(breathe, { toValue: 0.5, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [searching]);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={styles.maskTop} />
      <View style={styles.maskBottom} />
      <View style={styles.maskLeft} />
      <View style={styles.maskRight} />
      <View style={styles.guideFrame} />
      <Animated.View style={[styles.guide, { opacity: breathe }]}>
        <View style={[styles.corner, { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4 }]} />
        <View style={[styles.corner, { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4 }]} />
        <View style={[styles.corner, { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4 }]} />
        <View style={[styles.corner, { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4 }]} />
      </Animated.View>
    </View>
  );
}

/** Pulsing halo ring behind the shutter while the lock is stable. */
function ShutterHalo() {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1100, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
    );
    loop.start();
    return () => loop.stop();
  }, []);

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.shutterHalo,
        {
          opacity: pulse.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.75, 0] }),
          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1.3] }) }],
        },
      ]}
    />
  );
}

/** Slow beam sweeping the guide area while no sheet is detected yet. */
function SearchingBeam() {
  const [h, setH] = useState(0);
  const sweep = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(sweep, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(sweep, { toValue: 0, duration: 1500, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, []);

  const translateY = sweep.interpolate({ inputRange: [0, 1], outputRange: [0, Math.max(0, h - 5)] });

  return (
    <View pointerEvents="none" style={styles.searchArea} onLayout={(e) => setH(e.nativeEvent.layout.height)}>
      <Animated.View style={[styles.searchBeam, { transform: [{ translateY }] }]}>
        <View style={styles.searchBeamLine} />
      </Animated.View>
    </View>
  );
}

/**
 * Green page outline + status chip drawn over the live viewfinder, styled
 * like a document scanner. Corners, bracket arms and dots are Animated
 * values so the quad glides between detection ticks instead of jumping;
 * the tint fill animates via a CSS clip-path transition. `stable` (a few
 * consecutive locks) flips the chip to "ready to capture".
 */
function LiveQuadOverlay({ quad }: { quad: { pts: Pt[]; locked: boolean; stable: boolean; progress: number } | null }) {
  const color = quad?.stable ? '#4ADE80' : quad?.locked ? '#4ADE80' : '#FBBF24';
  const dots = useRef(Array.from({ length: 4 }, () => new Animated.ValueXY())).current;
  const arms = useRef(Array.from({ length: 8 }, () => new Animated.ValueXY())).current;
  const pulse = useRef(new Animated.Value(1)).current;
  const chipScale = useRef(new Animated.Value(1)).current;
  const positioned = useRef(false);
  const prevStable = useRef(false);

  // Little celebratory pop on the chip the moment detection locks steady.
  useEffect(() => {
    if (quad?.stable && !prevStable.current) {
      Animated.sequence([
        Animated.timing(chipScale, { toValue: 1.08, duration: 140, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
        Animated.spring(chipScale, { toValue: 1, friction: 6, tension: 120, useNativeDriver: Platform.OS !== 'web' }),
      ]).start();
    }
    prevStable.current = !!quad?.stable;
  }, [quad?.stable]);

  // Glide every overlay element toward the newest quad positions.
  useEffect(() => {
    if (!quad) {
      positioned.current = false;
      return;
    }
    // First sighting: snap straight onto the sheet instead of flying in
    // from the corner of the screen.
    if (!positioned.current) {
      positioned.current = true;
      quad.pts.forEach((p, i) => {
        dots[i].setValue({ x: p.x - 5, y: p.y - 5 });
        const next = quad.pts[(i + 1) % 4];
        const prev = quad.pts[(i - 1 + 4) % 4];
        [Math.atan2(next.y - p.y, next.x - p.x), Math.atan2(prev.y - p.y, prev.x - p.x)].forEach((a, j) => {
          arms[i * 2 + j].setValue({ x: p.x + (Math.cos(a) * QUAD_ARM) / 2 - QUAD_ARM / 2, y: p.y + (Math.sin(a) * QUAD_ARM) / 2 - 2 });
        });
      });
      return;
    }
    const moves: Animated.CompositeAnimation[] = [];
    quad.pts.forEach((p, i) => {
      moves.push(Animated.timing(dots[i], { toValue: { x: p.x - 5, y: p.y - 5 }, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' }));
      const next = quad.pts[(i + 1) % 4];
      const prev = quad.pts[(i - 1 + 4) % 4];
      [Math.atan2(next.y - p.y, next.x - p.x), Math.atan2(prev.y - p.y, prev.x - p.x)].forEach((a, j) => {
        moves.push(
          Animated.timing(arms[i * 2 + j], {
            toValue: { x: p.x + (Math.cos(a) * QUAD_ARM) / 2 - QUAD_ARM / 2, y: p.y + (Math.sin(a) * QUAD_ARM) / 2 - 2 },
            duration: 260,
            easing: Easing.out(Easing.quad),
            useNativeDriver: Platform.OS !== 'web',
          }),
        );
      });
    });
    Animated.parallel(moves).start();
  }, [quad?.pts]);

  // Gentle breathing pulse on the tint once detection locks on.
  useEffect(() => {
    if (!quad?.locked) {
      pulse.stopAnimation();
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.6, duration: 800, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(pulse, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [quad?.locked]);

  const angles = quad
    ? quad.pts.flatMap((p, i) => {
        const next = quad.pts[(i + 1) % 4];
        const prev = quad.pts[(i - 1 + 4) % 4];
        return [(Math.atan2(next.y - p.y, next.x - p.x) * 180) / Math.PI, (Math.atan2(prev.y - p.y, prev.x - p.x) * 180) / Math.PI];
      })
    : [];

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {!quad ? <SearchingBeam /> : null}
      {quad && Platform.OS === 'web' ? (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { opacity: pulse },
            // @ts-expect-error clip-path + transition are web-only styles.
            { clipPath: `polygon(${quad.pts.map((p) => `${p.x}px ${p.y}px`).join(', ')})`, transition: 'clip-path 0.26s linear', backgroundColor: quad.locked ? 'rgba(74,222,128,0.15)' : 'rgba(251,191,36,0.10)' },
          ]}
        />
      ) : null}
      {quad && Platform.OS === 'web'
        ? quad.pts.map((a, i) => {
            const b = quad.pts[(i + 1) % 4];
            const len = Math.hypot(b.x - a.x, b.y - a.y);
            const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
            return (
              <View
                key={`e${i}`}
                style={{
                  position: 'absolute',
                  left: a.x,
                  top: a.y - 1.5,
                  width: len,
                  height: 3,
                  borderRadius: 2,
                  backgroundColor: color,
                  opacity: 0.55,
                  transform: [{ translateX: -len / 2 }, { rotate: `${angle}deg` }, { translateX: len / 2 }],
                  transition: 'all 0.26s ease-out',
                  boxShadow: `0 0 6px ${color}`,
                } as object}
              />
            );
          })
        : null}
      {quad
        ? angles.map((angle, i) => (
            <Animated.View
              key={i}
              style={{
                position: 'absolute',
                width: QUAD_ARM,
                height: 4,
                borderRadius: 2,
                backgroundColor: color,
                transform: [{ translateX: arms[i].x }, { translateY: arms[i].y }, { rotate: `${angle}deg` }],
              }}
            />
          ))
        : null}
      {quad
        ? quad.pts.map((_, i) => (
            <Animated.View
              key={`d${i}`}
              style={{
                position: 'absolute',
                width: 10,
                height: 10,
                borderRadius: 5,
                backgroundColor: '#fff',
                borderWidth: 2,
                borderColor: color,
                transform: [{ translateX: dots[i].x }, { translateY: dots[i].y }],
              }}
            />
          ))
        : null}
      <Animated.View
        style={[
          styles.detectChip,
          { transform: [{ scale: chipScale }] },
          quad?.stable && { backgroundColor: 'rgba(22,163,74,0.82)' },
          quad && !quad.stable && { backgroundColor: 'rgba(146,109,16,0.72)' },
        ]}
      >
        <View style={[styles.detectDot, { backgroundColor: quad?.stable ? '#fff' : quad?.locked ? '#4ADE80' : quad ? '#FBBF24' : '#9CA3AF' }]} />
        <Text style={styles.detectText}>
          {quad?.stable ? 'Locked — ready to capture' : quad?.locked ? 'Sheet detected — hold steady' : quad ? 'Sheet found — keep it in frame' : 'Looking for the sheet…'}
        </Text>
        {quad ? (
          <View style={styles.lockDots}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={[styles.lockDot, quad.progress * 4 > i && { backgroundColor: quad.stable ? '#fff' : '#4ADE80' }]} />
            ))}
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

/**
 * Re-encode the captured photo so the uploaded pixels and the crop quad share
 * the same frame: EXIF orientation is baked into the pixels and big photos
 * are capped at 1800px — same normalization the web path does via canvas.
 */
async function normalizePhoto(uri: string): Promise<string | null> {
  try {
    const dims = await new Promise<{ w: number; h: number } | null>((resolve) => {
      Image.getSize(uri, (w, h) => resolve({ w, h }), () => resolve(null));
    });
    const actions: ImageManipulator.Action[] = [];
    if (dims && Math.max(dims.w, dims.h) > 1800) {
      actions.push({ resize: dims.w >= dims.h ? { width: 1800 } : { height: 1800 } });
    }
    const r = await ImageManipulator.manipulateAsync(uri, actions, {
      format: ImageManipulator.SaveFormat.JPEG,
      compress: 0.85,
    });
    return r.uri;
  } catch {
    return null;
  }
}

/**
 * CamScanner-style crop screen: the captured photo with the detected page
 * quad drawn over it and four draggable corner handles. The adjusted corners
 * (in image pixels) travel with the upload — the OMR service rectifies the
 * page with them.
 */
function CropReview({ page, onRetake, onKeep }: { page: PickedFile; onRetake: () => void; onKeep: (corners: number[][] | null) => void }) {
  const [img, setImg] = useState<{ w: number; h: number } | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0, px: 0, py: 0 });
  const [pts, setPts] = useState<Pt[]>([]);
  const [detected, setDetected] = useState(false);
  const boxRef = useRef<any>(null);
  const layout = useRef({ iw: 1, ih: 1, scale: 1, ox: 0, oy: 0 });
  const ptsRef = useRef<Pt[]>([]);
  const adjusted = useRef(false);
  ptsRef.current = pts;

  useEffect(() => {
    let alive = true;
    Image.getSize(
      page.uri,
      async (w, h) => {
        const quad = await detectQuad(page.uri, w, h);
        if (alive) {
          setImg({ w, h });
          setPts(quad ?? insetQuad(w, h));
          setDetected(quad !== null);
        }
      },
      () => { if (alive) setImg({ w: 1, h: 1 }); },
    );
    return () => { alive = false; };
  }, [page.uri]);

  // Confident detection auto-advances into the scan animation; any manual
  // corner drag cancels it so the reviewer can still correct the quad.
  useEffect(() => {
    if (!detected) return undefined;
    const timer = setTimeout(() => {
      if (!adjusted.current) onKeep(ptsRef.current.map((p) => [Math.round(p.x), Math.round(p.y)]));
    }, 900);
    return () => clearTimeout(timer);
  }, [detected]);

  // image px -> display px transform for the contain-fitted preview.
  const scale = img && box.w ? Math.min(box.w / img.w, box.h / img.h) : 1;
  const ox = img ? (box.w - img.w * scale) / 2 : 0;
  const oy = img ? (box.h - img.h * scale) / 2 : 0;
  layout.current = { iw: img?.w ?? 1, ih: img?.h ?? 1, scale, ox, oy };

  const makeHandle = (index: number) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => { adjusted.current = true; },
      onPanResponderMove: (evt) => {
        const { iw, ih, scale: s, ox: lx, oy: ly } = layout.current;
        const ix = clamp((evt.nativeEvent.pageX - box.px - lx) / s, 0, iw);
        const iy = clamp((evt.nativeEvent.pageY - box.py - ly) / s, 0, ih);
        setPts((cur) => cur.map((p, j) => (j === index ? { x: ix, y: iy } : p)));
      },
    });
  const responders = useMemo(() => [0, 1, 2, 3].map(makeHandle), []);

  const measure = () => {
    boxRef.current?.measure((_x: number, _y: number, w: number, h: number, pageX: number, pageY: number) =>
      setBox({ w, h, px: pageX, py: pageY }),
    );
  };

  const disp = pts.map((p) => ({ x: ox + p.x * scale, y: oy + p.y * scale }));
  const edges = disp.map((a, i) => {
    const b = disp[(i + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    return { left: (a.x + b.x) / 2 - len / 2, top: (a.y + b.y) / 2 - 1, len, angle, key: i };
  });

  return (
    <View style={styles.cropRoot}>
      <Text style={styles.cropTitle}>Adjust the corners of the sheet</Text>
      <View ref={boxRef} style={styles.cropBox} onLayout={measure}>
        {img ? <Image source={{ uri: page.uri }} style={StyleSheet.absoluteFill} resizeMode="contain" /> : null}
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {edges.map((e) => (
            <View
              key={e.key}
              style={[styles.cropEdge, { left: e.left, top: e.top, width: e.len, transform: [{ rotate: `${e.angle}deg` }] }]}
            />
          ))}
          {disp.map((p, i) => (
            <View
              key={i}
              {...responders[i].panHandlers}
              style={[styles.cropHandle, { left: p.x - 14, top: p.y - 14 }]}
            />
          ))}
        </View>
      </View>
      <ButtonRow>
        <Button label="Retake" variant="secondary" onPress={onRetake} />
        <Button
          label="Use scan"
          onPress={() =>
            onKeep(detected || adjusted.current ? pts.map((p) => [Math.round(p.x), Math.round(p.y)]) : null)
          }
        />
      </ButtonRow>
    </View>
  );
}

/**
 * Post-capture scan screen: the photo with a scan beam sweeping down then up
 * (CamScanner-style "enhancing" effect), then a success pop — a check badge
 * springing in with "Page captured" — before handing the page back.
 */
function ScanningOverlay({ uri, onDone }: { uri: string; onDone: () => void }) {
  const progress = useRef(new Animated.Value(0)).current;
  const checkScale = useRef(new Animated.Value(0)).current;
  const checkFade = useRef(new Animated.Value(0)).current;
  const ringScale = useRef(new Animated.Value(0.6)).current;
  const ringFade = useRef(new Animated.Value(0.5)).current;
  const [boxH, setBoxH] = useState(0);
  const [done, setDone] = useState(false);
  const [pct, setPct] = useState(0);
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    // The sweep value drives a smooth 0→100% readout and the phase label:
    // going down = scanning (0–55%), sweeping back up = enhancing (55–99%).
    let prev = 0;
    let secondHalf = false;
    const id = progress.addListener(({ value }) => {
      if (value < prev - 0.001) secondHalf = true;
      prev = value;
      if (secondHalf) setPhase(1);
      const p = secondHalf ? 55 + (1 - value) * 44 : value * 55;
      setPct(Math.min(99, Math.round(p)));
    });
    const sweep = Animated.sequence([
      Animated.timing(progress, { toValue: 1, duration: 850, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(progress, { toValue: 0, duration: 850, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
    ]);
    sweep.start(({ finished }) => {
      if (!finished) return;
      setPct(100);
      setDone(true);
      Animated.parallel([
        Animated.spring(checkScale, { toValue: 1, friction: 5, tension: 90, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(checkFade, { toValue: 1, duration: 220, useNativeDriver: Platform.OS !== 'web' }),
        Animated.spring(ringScale, { toValue: 1.45, friction: 4, tension: 60, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(ringFade, { toValue: 0, duration: 500, useNativeDriver: Platform.OS !== 'web' }),
      ]).start(() => setTimeout(onDone, 550));
    });
    return () => { progress.removeListener(id); sweep.stop(); };
  }, []);

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [0, Math.max(0, boxH - 6)] });
  const frameCorner = (pos: object) => <View style={[styles.scanCorner, pos]} pointerEvents="none" />;

  return (
    <View style={styles.scanRoot}>
      <View style={styles.scanFrame} onLayout={(e) => setBoxH(e.nativeEvent.layout.height)}>
        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="contain" />
        {frameCorner({ top: 8, left: 8, borderTopWidth: 3, borderLeftWidth: 3 })}
        {frameCorner({ top: 8, right: 8, borderTopWidth: 3, borderRightWidth: 3 })}
        {frameCorner({ bottom: 8, left: 8, borderBottomWidth: 3, borderLeftWidth: 3 })}
        {frameCorner({ bottom: 8, right: 8, borderBottomWidth: 3, borderRightWidth: 3 })}
        {done ? <View style={styles.scanFlashDone} /> : null}
        {!done ? (
          <Animated.View style={[styles.scanBeam, { transform: [{ translateY }] }]} pointerEvents="none">
            <View style={styles.scanGlow} />
            <View style={styles.scanLine} />
          </Animated.View>
        ) : null}
        {done ? (
          <Animated.View style={[styles.scanCheckWrap, { opacity: checkFade, transform: [{ scale: checkScale }] }]} pointerEvents="none">
            <Animated.View style={[styles.scanCheckRing, { opacity: ringFade, transform: [{ scale: ringScale }] }]} />
            <View style={styles.scanCheckCircle}>
              <Ionicons name="checkmark" size={34} color="#fff" />
            </View>
          </Animated.View>
        ) : null}
      </View>
      <Animated.Text style={[styles.scanText, done && { color: '#4ADE80', opacity: checkFade }]}>
        {done ? 'Page captured' : phase === 0 ? 'Scanning answer sheet…' : 'Enhancing page…'}
      </Animated.Text>
      {!done ? <Text style={styles.scanPct}>{pct}%</Text> : null}
    </View>
  );
}

/**
 * Full-screen camera with an alignment frame for the standardized answer sheet.
 * Capture each page of the student's paper, then press Done — all pages are
 * uploaded as one paper. The four corner markers of the sheet should sit
 * inside the guide corners.
 */
export function CameraCapture({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: (pages: PickedFile[]) => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [webGranted, setWebGranted] = useState(false);
  const [asking, setAsking] = useState(false);
  const [ready, setReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pages, setPages] = useState<PickedFile[]>([]);
  const [pending, setPending] = useState<PickedFile | null>(null);
  const [scanning, setScanning] = useState<PickedFile | null>(null);
  const shutter = useRef(new Animated.Value(0)).current;

  const flashShutter = () => {
    shutter.setValue(0.85);
    Animated.timing(shutter, { toValue: 0, duration: 380, useNativeDriver: Platform.OS !== 'web' }).start();
  };

  useEffect(() => {
    if (visible) {
      setPages([]);
      setPending(null);
      setScanning(null);
      setError(null);
      setWebGranted(false);
    }
  }, [visible]);

  /**
   * On web, expo-camera's requestPermission does not surface the browser
   * prompt reliably, so we ask getUserMedia directly — that is what actually
   * triggers (and re-triggers) the browser permission dialog.
   */
  const allowCamera = async () => {
    setError(null);
    if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('This browser does not support camera access.');
        return;
      }
      setAsking(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        stream.getTracks().forEach((t) => t.stop());
        setWebGranted(true);
        await requestPermission?.().catch(() => undefined);
      } catch {
        setError('Camera is blocked. Click the camera/lock icon in the address bar, allow camera access for this site, then press "Allow camera" again.');
      } finally {
        setAsking(false);
      }
      return;
    }
    await requestPermission?.();
  };

  const granted = webGranted || !!permission?.granted;
  const liveQuad = useLiveQuad(visible && granted && !pending && !scanning);

  const capture = async () => {
    if (!camera.current || !ready || pages.length >= MAX_PAGES) return;
    setCapturing(true);
    setError(null);
    try {
      const moving = await checkSteady();
      if (moving) {
        setError(moving);
        return;
      }
      flashShutter();
      const photo = await camera.current.takePictureAsync({ quality: 0.9 });
      if (!photo) throw new Error('No image was captured.');
      const problem = await validatePhoto(photo.uri);
      if (problem) {
        setError(problem);
        return;
      }
      const name = `answer-sheet-${Date.now()}.jpg`;
      const shrunk = await shrinkImage(photo.uri, name);
      // Native: bake EXIF orientation + cap size so the crop quad and the
      // uploaded pixels share the same frame.
      const normalized = shrunk ? null : await normalizePhoto(photo.uri);
      // Crop-review first (corner handles), then the scan animation keeps it.
      setPending({
        uri: shrunk?.uri ?? normalized ?? photo.uri,
        name,
        mimeType: 'image/jpeg',
        file: shrunk?.file,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not capture the image.');
    } finally {
      setCapturing(false);
    }
  };

  const removePage = (index: number) => setPages((current) => current.filter((_, i) => i !== index));

  const finishScan = () => {
    if (scanning) setPages((current) => [...current, scanning]);
    setScanning(null);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        {!permission && !webGranted ? (
          <Text style={styles.message}>Checking camera permission...</Text>
        ) : !granted ? (
          <View style={styles.center}>
            <Text style={styles.message}>Camera access is required to capture answer sheets.</Text>
            {error ? <Text style={[styles.message, { color: '#FFCDD2' }]}>{error}</Text> : null}
            <ButtonRow>
              <Button label={asking ? 'Asking browser...' : 'Allow camera'} onPress={allowCamera} disabled={asking} />
              <Button label="Cancel" variant="secondary" onPress={onClose} />
            </ButtonRow>
          </View>
        ) : pending ? (
          <CropReview
            page={pending}
            onRetake={() => setPending(null)}
            onKeep={(corners) => {
              setScanning(corners ? { ...pending, corners } : pending);
              setPending(null);
            }}
          />
        ) : scanning ? (
          <ScanningOverlay uri={scanning.uri} onDone={finishScan} />
        ) : (
          <>
            <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" autofocus="on" onCameraReady={() => { setReady(true); void tuneWebCamera(); }} onMountError={(e) => setError(`Could not start the camera: ${e.message}`)} />
            <GuideOverlay searching={!liveQuad} />
            <LiveQuadOverlay quad={liveQuad} />
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#fff', opacity: shutter }]} />
            <View style={styles.controls}>
              <Text style={styles.tip}>
                {pages.length
                  ? `Page ${pages.length} of ${MAX_PAGES} captured — take the next page or press Done.`
                  : 'Place the sheet flat in good light. Align the four corner markers inside the guide.'}
              </Text>
              {pages.length ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.thumbRow} contentContainerStyle={{ gap: 8 }}>
                  {pages.map((page, index) => (
                    <Pressable key={page.uri} accessibilityRole="button" accessibilityLabel={`Remove page ${index + 1}`} onPress={() => removePage(index)}>
                      <Image source={{ uri: page.uri }} style={styles.thumb} />
                      <View style={styles.thumbBadge}>
                        <Ionicons name="close" size={10} color="#fff" />
                      </View>
                      <Text style={styles.thumbLabel}>{index + 1}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
              {error ? <Text style={{ color: '#FFCDD2', textAlign: 'center' }}>{error}</Text> : null}
              <View style={styles.captureRow}>
                <Pressable accessibilityRole="button" onPress={onClose} style={styles.sideBtn}>
                  <Text style={styles.sideBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={pages.length ? 'Capture next page' : 'Capture'}
                  onPress={capture}
                  disabled={!ready || capturing || pages.length >= MAX_PAGES}
                  style={({ pressed }) => [styles.shutterOuter, (!ready || pages.length >= MAX_PAGES) && { opacity: 0.45 }, pressed && { transform: [{ scale: 0.92 }] }, liveQuad?.stable && { borderColor: '#4ADE80' }]}
                >
                  {liveQuad?.stable && !capturing ? <ShutterHalo /> : null}
                  {capturing ? <ActivityIndicator color="#fff" /> : <View style={[styles.shutterInner, liveQuad?.stable && { backgroundColor: '#4ADE80' }]} />}
                </Pressable>
                {pages.length ? (
                  <Pressable accessibilityRole="button" onPress={() => onDone(pages)} style={[styles.sideBtn, styles.doneBtn]}>
                    <Text style={[styles.sideBtnText, { color: '#fff' }]}>Done · {pages.length}</Text>
                  </Pressable>
                ) : (
                  <View style={styles.sideBtn} />
                )}
              </View>
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  message: { color: '#fff', textAlign: 'center', marginBottom: spacing.lg },
  guide: { position: 'absolute', top: '10%', bottom: '22%', left: '8%', right: '8%' },
  corner: { position: 'absolute', width: 36, height: 36, borderColor: colors.accent },
  guideFrame: { position: 'absolute', top: '10%', bottom: '22%', left: '8%', right: '8%', borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)', borderStyle: 'dashed', borderRadius: 10 },
  maskTop: { position: 'absolute', top: 0, left: 0, right: 0, height: '10%', backgroundColor: 'rgba(0,0,0,0.42)' },
  maskBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, height: '22%', backgroundColor: 'rgba(0,0,0,0.42)' },
  maskLeft: { position: 'absolute', top: '10%', bottom: '22%', left: 0, width: '8%', backgroundColor: 'rgba(0,0,0,0.42)' },
  maskRight: { position: 'absolute', top: '10%', bottom: '22%', right: 0, width: '8%', backgroundColor: 'rgba(0,0,0,0.42)' },
  controls: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: spacing.lg, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center' },
  tip: { color: '#fff', textAlign: 'center', marginBottom: spacing.sm },
  detectChip: { position: 'absolute', top: '5%', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.55)' },
  detectDot: { width: 9, height: 9, borderRadius: 5 },
  detectText: { color: '#fff', fontSize: 12.5, fontWeight: '600', letterSpacing: 0.3 },
  lockDots: { flexDirection: 'row', gap: 3, marginLeft: 4 },
  lockDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.35)' },
  shutterHalo: { position: 'absolute', width: 74, height: 74, borderRadius: 37, borderWidth: 3, borderColor: '#4ADE80' },
  searchArea: { position: 'absolute', top: '10%', bottom: '22%', left: '8%', right: '8%' },
  searchBeam: { position: 'absolute', left: 0, right: 0, top: 0, height: 5 },
  searchBeamLine: { height: 3, borderRadius: 2, backgroundColor: 'rgba(74,222,128,0.55)', shadowColor: '#4ADE80', shadowOpacity: 0.6, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
  captureRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.lg, marginTop: spacing.sm },
  shutterOuter: { width: 74, height: 74, borderRadius: 37, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.15)' },
  shutterInner: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#fff' },
  sideBtn: { minWidth: 88, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 20, alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.14)' },
  sideBtnText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  doneBtn: { backgroundColor: colors.primary },
  thumbRow: { maxHeight: 64, marginBottom: spacing.sm },
  thumb: { width: 44, height: 58, borderRadius: 4, backgroundColor: '#333' },
  thumbBadge: { position: 'absolute', top: -5, right: -5, width: 16, height: 16, borderRadius: 8, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' },
  thumbLabel: { position: 'absolute', bottom: 2, left: 4, color: '#fff', fontSize: 10, fontWeight: '700', textShadowColor: '#000', textShadowRadius: 2 },
  scanRoot: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  scanFrame: { width: '88%', height: '72%', borderRadius: 8, overflow: 'hidden', backgroundColor: '#111' },
  scanBeam: { position: 'absolute', left: 0, right: 0, top: 0, height: 6 },
  scanGlow: { position: 'absolute', left: 0, right: 0, top: -22, height: 50, backgroundColor: 'rgba(74, 222, 128, 0.22)' },
  scanLine: { height: 4, borderRadius: 2, backgroundColor: '#4ADE80', shadowColor: '#4ADE80', shadowOpacity: 0.9, shadowRadius: 8, shadowOffset: { width: 0, height: 0 } },
  scanText: { color: '#fff', marginTop: spacing.lg, fontSize: 15, fontWeight: '600', letterSpacing: 0.4 },
  scanPct: { color: 'rgba(255,255,255,0.65)', marginTop: 6, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  scanCorner: { position: 'absolute', width: 22, height: 22, borderColor: 'rgba(74,222,128,0.8)' },
  scanCheckRing: { position: 'absolute', width: 68, height: 68, borderRadius: 34, borderWidth: 3, borderColor: '#4ADE80' },
  scanFlashDone: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(74,222,128,0.12)' },
  scanCheckWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  scanCheckCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#4ADE80',
    shadowOpacity: 0.6,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 0 },
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.85)',
  },
  cropRoot: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  cropTitle: { color: '#fff', fontSize: 15, fontWeight: '600', marginBottom: spacing.md },
  cropBox: { width: '94%', height: '74%', borderRadius: 8, overflow: 'hidden', backgroundColor: '#111', marginBottom: spacing.lg },
  cropEdge: { position: 'absolute', height: 2.5, backgroundColor: '#4ADE80' },
  cropHandle: { position: 'absolute', width: 28, height: 28, borderRadius: 14, borderWidth: 3, borderColor: '#4ADE80', backgroundColor: 'rgba(255,255,255,0.9)' },
});
