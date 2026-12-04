import { useEffect, useState } from 'react';
import { Image, Text, View } from 'react-native';

import { authService } from '@/services/authService';
import { protectedImageUri } from '@/services/fileTransfer';
import { colors } from '@/theme';

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

/** Profile photo (fetched with the auth token) with an initials fallback. */
export function UserAvatar({
  userId,
  name,
  version,
  size = 34,
  color = colors.purple,
  textColor = '#fff',
  previewUri,
}: {
  userId: number;
  name: string;
  version?: string | null;
  size?: number;
  color?: string;
  textColor?: string;
  /** Local image shown immediately (e.g. while a new photo uploads). */
  previewUri?: string | null;
}) {
  const [loaded, setLoaded] = useState<string | null>(null);
  const uri = previewUri ?? loaded;

  useEffect(() => {
    let alive = true;
    // Keep showing the previous photo until the new one is ready (no flash to initials).
    if (!version) {
      setLoaded(null);
      return;
    }
    protectedImageUri(authService.avatarPath(userId, version))
      .then((value) => alive && setLoaded(value))
      .catch(() => alive && setLoaded(null));
    return () => {
      alive = false;
    };
  }, [userId, version]);

  const box = { width: size, height: size, borderRadius: size / 2 };
  if (uri) {
    return <Image source={{ uri }} style={[box, { backgroundColor: colors.background }]} accessibilityLabel={`${name}'s profile photo`} />;
  }
  return (
    <View style={[box, { backgroundColor: color, alignItems: 'center', justifyContent: 'center' }]}>
      <Text style={{ color: textColor, fontWeight: '700', fontSize: size * 0.38 }}>{initials(name)}</Text>
    </View>
  );
}
