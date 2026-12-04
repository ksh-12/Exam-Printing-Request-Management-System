import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import { getApiUrl } from '@/config/env';
import { api } from './api';
import { tokenStorage } from './tokenStorage';
import type { PickedFile } from './types';

export const MAX_UPLOAD_MB = 20;

/**
 * Downscale a web image to a compact JPEG (~1800px max) so uploads and OMR
 * processing are much faster than shipping full-resolution photos. Returns
 * null on non-web or when shrinking fails (caller keeps the original).
 */
export async function shrinkImage(uri: string, name = `answer-sheet-${Date.now()}.jpg`): Promise<{ uri: string; file: Blob } | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('unreadable image'));
      el.src = uri;
    });
    const scale = Math.min(1, 1800 / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
    if (!blob) return null;
    return { uri: URL.createObjectURL(blob), file: blob };
  } catch {
    return null;
  }
}

/** Web-only image downscale for picked files; PDFs and other types pass through. */
export async function shrinkPickedFile(file: PickedFile): Promise<PickedFile> {
  if (!file.mimeType?.startsWith('image/') || file.mimeType === 'image/gif') return file;
  const shrunk = await shrinkImage(file.uri, file.name.replace(/\.[^.]+$/, '') + '.jpg');
  if (!shrunk) return file;
  return { ...file, uri: shrunk.uri, file: shrunk.file, mimeType: 'image/jpeg', size: shrunk.file.size };
}

export const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Pick one PDF (or, with allowWord, a .docx) document. Returns null when the user cancels. */
export async function pickPdf(allowWord = false): Promise<PickedFile | null> {
  // Browsers filter the file dialog by extension; native pickers only understand MIME types.
  const type = allowWord
    ? Platform.OS === 'web'
      ? ['.pdf', '.docx', 'application/pdf', DOCX_MIME_TYPE]
      : ['application/pdf', DOCX_MIME_TYPE]
    : 'application/pdf';
  const result = await DocumentPicker.getDocumentAsync({ type, copyToCacheDirectory: true });
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  return {
    uri: asset.uri,
    name: asset.name,
    mimeType: asset.mimeType ?? (asset.name.toLowerCase().endsWith('.docx') ? DOCX_MIME_TYPE : 'application/pdf'),
    size: asset.size,
    file: asset.file,
  };
}

/** Pick an image or PDF of a scanned answer sheet. */
export async function pickScanDocument(): Promise<PickedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['image/jpeg', 'image/png', 'application/pdf'],
    copyToCacheDirectory: true,
  });
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  return {
    uri: asset.uri,
    name: asset.name,
    mimeType: asset.mimeType ?? 'application/octet-stream',
    size: asset.size,
    file: asset.file,
  };
}

function fromImageAsset(asset: ImagePicker.ImagePickerAsset): PickedFile {
  const mimeType = asset.mimeType ?? 'image/jpeg';
  const extension = mimeType.includes('png') ? 'png' : 'jpg';
  return {
    uri: asset.uri,
    name: asset.fileName ?? `answer-sheet-${Date.now()}.${extension}`,
    mimeType,
    size: asset.fileSize,
  };
}

export async function pickImageFromLibrary(): Promise<PickedFile | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
  if (result.canceled || !result.assets?.length) return null;
  return fromImageAsset(result.assets[0]);
}

export async function captureImageWithCamera(): Promise<PickedFile | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    throw new Error('Camera permission is required to capture answer sheets.');
  }
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
  if (result.canceled || !result.assets?.length) return null;
  return fromImageAsset(result.assets[0]);
}

/** Square-cropped profile photo from the library or the camera. */
export async function pickAvatarImage(source: 'library' | 'camera'): Promise<PickedFile | null> {
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('Camera permission is required to take a profile photo.');
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  const mimeType = asset.mimeType ?? 'image/jpeg';
  return {
    uri: asset.uri,
    name: asset.fileName ?? `profile-${Date.now()}.${mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg'}`,
    mimeType,
    size: asset.fileSize,
    file: (asset as { file?: Blob }).file,
  };
}

export function validateUploadSize(file: PickedFile): string | null {
  if (file.size && file.size > MAX_UPLOAD_MB * 1024 * 1024) {
    return `File is too large. Maximum size is ${MAX_UPLOAD_MB} MB.`;
  }
  return null;
}

/**
 * Best-effort page count for a picked PDF. Reads the raw file text and counts
 * page objects; falls back to the largest `/Count` on a `/Pages` node for
 * compressed files. Returns null when the count cannot be determined.
 */
export async function pdfPageCount(file: PickedFile): Promise<number | null> {
  try {
    let text: string;
    if (Platform.OS === 'web' && file.file) {
      text = await file.file.text();
    } else {
      text = await new File(file.uri).text();
    }
    const pages = text.match(/\/Type\s*\/Page(?![a-zA-Z])/g)?.length ?? 0;
    if (pages > 0) return pages;
    const counts = [...text.matchAll(/\/Count\s+(\d+)/g)].map((m) => Number(m[1])).filter((n) => n > 0 && n < 100000);
    return counts.length ? Math.max(...counts) : null;
  } catch {
    return null;
  }
}

function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * Download a protected file from the API (JWT sent in the Authorization header)
 * and save it (web) or open the share sheet (native).
 */
export async function downloadProtectedFile(path: string, filename: string) {
  if (Platform.OS === 'web') {
    const response = await api.get<Blob>(path, { responseType: 'blob' });
    triggerBrowserDownload(response.data, filename);
    return;
  }

  const token = await tokenStorage.get();
  const directory = new Directory(Paths.cache, 'downloads');
  if (!directory.exists) directory.create();
  const target = new File(directory, filename);
  if (target.exists) target.delete();

  const file = await File.downloadFileAsync(`${getApiUrl()}${path}`, target, {
    headers: { Authorization: `Bearer ${token ?? ''}`, Accept: '*/*' },
  });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri);
  }
}

/** Save a generated text file (e.g. CSV export) — browser download on web, share sheet on native. */
export async function downloadTextFile(filename: string, content: string, mimeType = 'text/csv') {
  if (Platform.OS === 'web') {
    triggerBrowserDownload(new Blob([content], { type: `${mimeType};charset=utf-8` }), filename);
    return;
  }
  const file = new File(Paths.cache, filename);
  if (file.exists) file.delete();
  file.write(content);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri);
  }
}

/** Fetch a protected image and return a URI that an <Image> can display. */
export async function protectedImageUri(path: string): Promise<string> {
  if (Platform.OS === 'web') {
    const response = await api.get<Blob>(path, { responseType: 'blob' });
    return URL.createObjectURL(response.data);
  }
  const token = await tokenStorage.get();
  const directory = new Directory(Paths.cache, 'previews');
  if (!directory.exists) directory.create();
  const target = new File(directory, `${path.replace(/[^a-z0-9]/gi, '_')}.jpg`);
  if (target.exists) target.delete();
  const file = await File.downloadFileAsync(`${getApiUrl()}${path}`, target, {
    headers: { Authorization: `Bearer ${token ?? ''}` },
  });
  return file.uri;
}

/**
 * Fetch a protected file (JWT sent in the Authorization header) and open it
 * for printing.
 *
 * Web: pass a window opened synchronously inside the click handler (pop-up
 * blockers reject windows created after awaits). The file loads in that tab
 * where staff sees the actual document, and an automatic print attempt is
 * made once it finishes loading. With no window, falls back to a hidden
 * iframe print.
 * Native: downloads to cache and opens the system print UI.
 */
export async function printProtectedFile(path: string, filename: string, win?: Window | null) {
  if (Platform.OS === 'web') {
    const response = await api.get<Blob>(path, { responseType: 'blob' });
    const blob = response.data instanceof Blob ? response.data : new Blob([response.data as BlobPart], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);

    if (win) {
      win.onload = () => {
        try {
          win.print();
        } catch {
          // The viewer's own print button is still available.
        }
      };
      win.location.href = url;
      return;
    }

    await new Promise<void>((resolve) => {
      const frame = document.createElement('iframe');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
      frame.src = url;
      frame.onload = () => {
        try {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
        } catch {
          window.open(url, '_blank');
        }
        frame.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
        resolve();
      };
      document.body.appendChild(frame);
    });
    return;
  }

  const token = await tokenStorage.get();
  const directory = new Directory(Paths.cache, 'print');
  if (!directory.exists) directory.create();
  const target = new File(directory, filename);
  if (target.exists) target.delete();
  const file = await File.downloadFileAsync(`${getApiUrl()}${path}`, target, {
    headers: { Authorization: `Bearer ${token ?? ''}`, Accept: '*/*' },
  });
  await Print.printAsync({ uri: file.uri });
}

/** Print an HTML report (browser print dialog on web, system print on native). */
export async function printHtml(html: string) {
  if (Platform.OS === 'web') {
    const win = window.open('', '_blank');
    if (!win) throw new Error('Allow pop-ups to print the report.');
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
    return;
  }
  await Print.printAsync({ html });
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
