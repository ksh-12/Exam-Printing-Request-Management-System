import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';

import { CameraCapture } from '@/components/CameraCapture';
import { useDialog } from '@/components/Dialog';
import { RoleGuard } from '@/components/RoleGuard';
import { ErrorBanner, Loading, Pagination, Screen, SuccessBanner, Title } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { errorMessage } from '@/services/api';
import { examService, paperService } from '@/services/examService';
import { shrinkPickedFile, validateUploadSize } from '@/services/fileTransfer';
import type { PickedFile, StudentPaper } from '@/services/types';
import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';

const POLL_MS = 5000;
const PAGE_SIZE = 10;

type IconName = keyof typeof Ionicons.glyphMap;
type Tone = { bg: string; fg: string };
type FilterKey = 'all' | 'unassigned' | 'review' | 'checked' | 'passed' | 'scoreFailed' | 'processing' | 'failed';

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All Status' },
  { key: 'unassigned', label: 'Needs assignment' },
  { key: 'review', label: 'Needs review' },
  { key: 'checked', label: 'Checked' },
  { key: 'passed', label: 'Passed' },
  { key: 'scoreFailed', label: 'Failed score' },
  { key: 'processing', label: 'Processing' },
  { key: 'failed', label: 'Recognition failed' },
];

/**
 * Upload + recognition tracker: the bar shows real bytes uploaded (axios
 * progress events) and the stages advance automatically — "Recognition"
 * stays active while any paper is still processing on the server (tracked by
 * the papers poll), then checks itself off.
 */
/** Small check that springs in when a stage completes. */
function StageCheck() {
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 140, useNativeDriver: Platform.OS !== 'web' }).start();
  }, []);
  return (
    <Animated.View style={{ transform: [{ scale: pop }] }}>
      <Ionicons name="checkmark-circle" size={18} color={colors.success} />
    </Animated.View>
  );
}

/** Pulsing ring around the active stage's spinner. */
function StageActive() {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 750, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, []);
  return (
    <View style={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        style={{
          position: 'absolute',
          width: 20,
          height: 20,
          borderRadius: 10,
          borderWidth: 1.5,
          borderColor: colors.primary,
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }),
          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.3] }) }],
        }}
      />
      <ActivityIndicator size="small" color={colors.primary} />
    </View>
  );
}

/** Indeterminate shimmer that sweeps the track while a stage has no % data. */
function TrackShimmer() {
  const sweep = useRef(new Animated.Value(0)).current;
  const [w, setW] = useState(0);
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(sweep, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
    );
    loop.start();
    return () => loop.stop();
  }, []);
  const translateX = sweep.interpolate({ inputRange: [0, 1], outputRange: [-70, Math.max(70, w + 70)] });
  return (
    <View style={styles.progressTrack} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <Animated.View style={[styles.progressShimmer, { transform: [{ translateX }] }]} />
    </View>
  );
}

function UploadPanel({ upload, recognizing }: { upload: { pct: number; done: number; total: number } | null; recognizing: boolean }) {
  const uploaded = !upload || upload.pct >= 1;
  const enter = useRef(new Animated.Value(0)).current;
  const fill = useRef(new Animated.Value(0)).current;
  const [fillW, setFillW] = useState(0);

  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }).start();
  }, []);

  // Smooth the bar between byte-progress events instead of jumping.
  useEffect(() => {
    Animated.timing(fill, { toValue: upload?.pct ?? 1, duration: 240, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' }).start();
  }, [upload?.pct]);

  const stageIcon = (done: boolean, active: boolean) =>
    done ? <StageCheck /> : active ? <StageActive /> : <View style={styles.stageIdle} />;

  return (
    <Animated.View
      style={[
        styles.progressPanel,
        { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }] },
      ]}
    >
      <View style={styles.progressStage}>
        {stageIcon(uploaded, !uploaded)}
        <Text style={styles.progressLabel}>
          Upload {upload ? `${upload.done}/${upload.total} file${upload.total > 1 ? 's' : ''}` : 'complete'}
        </Text>
        {upload && !uploaded ? <Text style={styles.progressPct}>{Math.round(upload.pct * 100)}%</Text> : null}
      </View>
      <View style={styles.progressTrack} onLayout={(e) => setFillW(e.nativeEvent.layout.width)}>
        <Animated.View
          style={[
            styles.progressFill,
            { width: fill.interpolate({ inputRange: [0, 1], outputRange: [0, Math.max(1, fillW)] }) },
          ]}
        />
      </View>
      <View style={styles.progressStage}>
        {stageIcon(uploaded && !recognizing, uploaded && recognizing)}
        <Text style={styles.progressLabel}>
          {uploaded ? (recognizing ? 'Recognizing answers on the server…' : 'Recognition finished') : 'Recognition — queued'}
        </Text>
      </View>
      {uploaded && recognizing ? <TrackShimmer /> : null}
    </Animated.View>
  );
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '??';
}

/** Batch document pick: returns picked files (PDF / image). */
async function pickScans(): Promise<PickedFile[]> {
  const result = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], multiple: true, copyToCacheDirectory: true });
  if (result.canceled || !result.assets?.length) return [];
  return result.assets.map((a) => ({
    name: a.name ?? 'scan',
    uri: a.uri,
    mimeType: a.mimeType ?? 'application/octet-stream',
    size: a.size ?? 0,
    file: a.file,
  }));
}

const uncertainCount = (p: StudentPaper) =>
  (p.recognizedAnswers ?? []).filter((a) => (a.status === 'uncertain' || a.status === 'multiple') && !a.isCorrected).length;

const scorePassed = (p: StudentPaper) => {
  const total = Number(p.result?.totalPoints) || 0;
  return total > 0 && (Number(p.result?.score) / total) * 100 >= 75;
};

function recognitionOf(p: StudentPaper): { key: Exclude<FilterKey, 'all' | 'unassigned' | 'passed' | 'scoreFailed'> | 'pending'; label: string } & Tone {
  if (p.status === 'uploaded' || p.status === 'processing') return { key: 'processing', label: 'Processing', bg: colors.infoLight, fg: colors.info };
  if (p.status === 'failed') return { key: 'failed', label: 'Failed', bg: colors.dangerLight, fg: colors.danger };
  if (!p.result) return { key: 'pending', label: 'Pending', bg: '#ECEFF1', fg: '#546E7A' };
  const uncertain = uncertainCount(p);
  if (uncertain > 0) return { key: 'review', label: `${uncertain} uncertain`, bg: colors.warningLight, fg: colors.warning };
  const passed = scorePassed(p);
  return {
    key: 'checked',
    label: `Checked · ${Number(p.result.score)}/${Number(p.result.totalPoints) || 0}`,
    bg: passed ? colors.successLight : colors.dangerLight,
    fg: passed ? colors.success : colors.danger,
  };
}

function matchesFilter(p: StudentPaper, f: FilterKey) {
  if (f === 'all') return true;
  if (f === 'unassigned') return !p.studentId;
  if (f === 'passed' || f === 'scoreFailed') {
    if (!p.result || recognitionOf(p).key !== 'checked') return false;
    return f === 'passed' ? scorePassed(p) : !scorePassed(p);
  }
  return recognitionOf(p).key === f;
}

function Badge({ label, bg, fg }: { label: string } & Tone) {
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color: fg }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

function MatchBadge({ paper }: { paper: StudentPaper }) {
  return paper.studentId ? (
    <Badge label="Matched" bg={colors.successLight} fg={colors.success} />
  ) : (
    <Badge label="Unassigned" bg={colors.dangerLight} fg={colors.danger} />
  );
}

function StudentCell({ paper, rosterLabel }: { paper: StudentPaper; rosterLabel: string }) {
  if (!paper.studentId) {
    return (
      <Text style={[styles.meta, { color: colors.danger }]} numberOfLines={1}>
        {paper.studentNumber ? `ID not in ${rosterLabel} roster` : 'Select a student'}
      </Text>
    );
  }
  return (
    <View style={styles.studentCell}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{initials(paper.studentName)}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.strong} numberOfLines={1}>{paper.studentName}</Text>
        <Text style={styles.meta} numberOfLines={1}>{paper.studentNumber}</Text>
      </View>
    </View>
  );
}

function ActionButton({ paper, onAssign, onDelete, deleting, onRescan }: {
  paper: StudentPaper; onAssign: () => void; onDelete: () => void; deleting: boolean; onRescan: () => void;
}) {
  const canView = !!paper.studentId && !!paper.result;
  return (
    <View style={styles.actionRow}>
      {paper.status === 'failed' ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Re-scan paper ${paper.studentNumber || paper.id}`} onPress={onRescan} style={({ pressed }) => [styles.iconBtn, styles.iconBtnPrimary, pressed && { opacity: 0.7 }]}>
          <Ionicons name="scan-outline" size={16} color={colors.primary} />
        </Pressable>
      ) : null}
      {canView ? (
        <Pressable accessibilityRole="button" onPress={() => router.navigate(`/papers/${paper.id}` as Href)} style={({ pressed }) => [styles.outlineBtn, pressed && { opacity: 0.7 }]}>
          <Ionicons name="eye-outline" size={15} color={colors.primary} />
          <Text style={styles.outlineBtnText}>View</Text>
        </Pressable>
      ) : (
        <Pressable accessibilityRole="button" onPress={onAssign} style={({ pressed }) => [styles.solidBtnSm, pressed && { opacity: 0.85 }]}>
          <Ionicons name="person-add-outline" size={14} color="#fff" />
          <Text style={styles.solidBtnSmText}>{paper.studentId ? 'Change' : 'Assign'}</Text>
        </Pressable>
      )}
      {paper.status !== 'finalized' ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Delete paper ${paper.studentNumber || paper.id}`} disabled={deleting} onPress={onDelete} style={({ pressed }) => [styles.iconBtn, pressed && { opacity: 0.7 }]}>
          {deleting ? <ActivityIndicator size="small" color={colors.danger} /> : <Ionicons name="trash-outline" size={16} color={colors.danger} />}
        </Pressable>
      ) : null}
    </View>
  );
}

function SourceBox({ icon, title, subtitle, action, onPress, busy, solid }: {
  icon: IconName; title: string; subtitle: string; action: string; onPress: () => void; busy?: boolean; solid?: boolean;
}) {
  return (
    <View style={styles.source}>
      <View style={styles.sourceIcon}>
        <Ionicons name={icon} size={20} color={colors.primary} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.sourceTitle} numberOfLines={1}>{title}</Text>
        <Text style={styles.sourceSub} numberOfLines={2}>{subtitle}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        disabled={busy}
        style={({ pressed }) => [solid ? styles.solidBtnSm : styles.outlineBtn, (pressed || busy) && { opacity: 0.7 }]}
      >
        <Ionicons name={solid ? 'camera-outline' : 'cloud-upload-outline'} size={15} color={solid ? '#fff' : colors.primary} />
        <Text style={solid ? styles.solidBtnSmText : styles.outlineBtnText}>{action}</Text>
      </Pressable>
    </View>
  );
}

function AnsweredPapers() {
  const { confirm } = useDialog();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width } = useWindowDimensions();
  const isTable = width >= WIDE_BREAKPOINT - 100;

  const exam = useApiData(() => examService.show(id), [id], { key: `exam:${id}` });
  const papers = useApiData(() => examService.listPapers(id, { perPage: 100 }), [id], { key: `exam:${id}:papers` });
  const students = useApiData(() => examService.listStudents(id), [id], { key: `exam:${id}:students` });

  const [uploading, setUploading] = useState(false);
  // Real upload progress: per-request byte ratios aggregated over the batch,
  // so the bar reflects actual bytes sent — not a fake timer.
  const [upload, setUpload] = useState<{ pct: number; done: number; total: number } | null>(null);
  const uploadStats = useRef({ total: 1, done: 0, ratios: new Map<number, number>() });

  const beginUpload = (total: number) => {
    uploadStats.current = { total, done: 0, ratios: new Map() };
    setUpload({ pct: 0, done: 0, total });
  };
  const noteUpload = (key: number, ratio: number) => {
    const s = uploadStats.current;
    s.ratios.set(key, ratio);
    const inFlight = [...s.ratios.values()].reduce((a, b) => a + b, 0);
    setUpload({ pct: Math.min(1, (s.done + inFlight) / s.total), done: s.done, total: s.total });
  };
  const finishUploadFile = (key: number) => {
    const s = uploadStats.current;
    s.ratios.delete(key);
    s.done += 1;
    setUpload({ pct: Math.min(1, s.done / s.total), done: s.done, total: s.total });
  };
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [assignPaper, setAssignPaper] = useState<StudentPaper | null>(null);
  const [assignStudentId, setAssignStudentId] = useState('');
  const [assignSearch, setAssignSearch] = useState('');
  const [assignBusy, setAssignBusy] = useState(false);
  const [runBusy, setRunBusy] = useState(false);
  const [delBusy, setDelBusy] = useState<string | null>(null);
  const [rescanPaper, setRescanPaper] = useState<StudentPaper | null>(null);

  const pending = papers.data?.data.some((p) => p.status === 'uploaded' || p.status === 'processing');
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void papers.reload(), POLL_MS);
    return () => clearInterval(timer);
  }, [pending, papers.reload]);

  const rows = useMemo(
    () => [...(papers.data?.data ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [papers.data],
  );
  const roster = students.data?.data ?? [];
  const assignedIds = useMemo(() => new Set(rows.map((p) => p.studentId).filter(Boolean)), [rows]);
  const matched = rows.filter((p) => p.studentId).length;
  const unmatched = rows.length - matched;
  const notScanned = Math.max(0, roster.length - matched);
  const rosterLabel = `${exam.data?.program ?? ''} ${exam.data?.section ?? ''}`.trim() || 'class';

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .map((p, i) => ({ paper: p, no: i + 1 }))
      .filter(({ paper }) => matchesFilter(paper, filter))
      .filter(({ paper }) => !q || `${paper.studentNumber} ${paper.studentName} ${paper.originalName}`.toLowerCase().includes(q));
  }, [rows, filter, search]);

  const unassignedStudents = useMemo(() => {
    const q = assignSearch.trim().toLowerCase();
    return roster
      .filter((s) => !assignedIds.has(s.id))
      .filter((s) => !q || `${s.studentNumber} ${s.name}`.toLowerCase().includes(q));
  }, [roster, assignedIds, assignSearch]);

  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [filter, search]);
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const paged = useMemo(() => visible.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE), [visible, safePage]);

  const uploadFiles = async (files: PickedFile[]) => {
    if (!files.length) return;
    setError(null);
    setSuccess(null);
    setUploading(true);
    beginUpload(files.length);
    try {
      const failures: string[] = [];
      let uploaded = 0;
      // Up to 3 parallel uploads — faster batch, still gentle on shared hosting.
      const queue = [...files.entries()];
      await Promise.all(
        Array.from({ length: Math.min(3, queue.length) }, async () => {
          for (let entry = queue.shift(); entry; entry = queue.shift()) {
            const [idx, f] = entry;
            const sizeError = validateUploadSize(f);
            if (sizeError) {
              failures.push(sizeError);
              continue;
            }
            try {
              const target = await shrinkPickedFile(f);
              await examService.uploadPaper(id, null, target, (r) => noteUpload(idx, r));
              uploaded += 1;
            } catch (e) {
              failures.push(files.length > 1 ? `${f.name}: ${errorMessage(e)}` : errorMessage(e));
            } finally {
              finishUploadFile(idx);
            }
          }
        }),
      );
      if (uploaded) setSuccess(`${uploaded} paper(s) uploaded — recognition is processing.`);
      if (failures.length) setError(failures.join('\n'));
      await papers.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setUploading(false);
      setUpload(null);
    }
  };

  /** Camera captures: several page photos are uploaded as ONE student's paper. */
  const uploadAsOnePaper = async (files: PickedFile[]) => {
    if (!files.length) return;
    setError(null);
    setSuccess(null);
    setUploading(true);
    beginUpload(1);
    try {
      for (const f of files) {
        const sizeError = validateUploadSize(f);
        if (sizeError) {
          setError(sizeError);
          return;
        }
      }
      await examService.uploadPaper(id, null, files, (r) => noteUpload(0, r));
      finishUploadFile(0);
      setSuccess(`${files.length}-page paper uploaded — recognition is processing.`);
      await papers.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setUploading(false);
      setUpload(null);
    }
  };

  const browse = async () => {
    try {
      await uploadFiles(await pickScans());
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const openAssign = (paper: StudentPaper) => {
    setAssignPaper(paper);
    setAssignStudentId('');
    setAssignSearch('');
  };

  const doAssign = async () => {
    if (!assignPaper || !assignStudentId) return;
    setAssignBusy(true);
    setError(null);
    if (assignPaper.id.startsWith('demo')) {
      setAssignPaper(null);
      setAssignStudentId('');
      setAssignBusy(false);
      setSuccess('Paper assigned (preview).');
      return;
    }
    try {
      await paperService.assign(assignPaper.id, assignStudentId);
      setAssignPaper(null);
      setAssignStudentId('');
      await papers.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setAssignBusy(false);
    }
  };

  /**
   * Re-scan: replace a failed paper with a newly uploaded/captured scan.
   * Papers matched to a student are replaced in place by the backend;
   * the leftover unassigned failed row is removed once the new upload lands.
   */
  const rescanFiles = async (files: PickedFile[]) => {
    const target = rescanPaper;
    setRescanPaper(null);
    if (!files.length || !target) return;
    setError(null);
    setSuccess(null);
    setUploading(true);
    beginUpload(1);
    try {
      for (const f of files) {
        const sizeError = validateUploadSize(f);
        if (sizeError) {
          setError(sizeError);
          return;
        }
      }
      const shrunk = await Promise.all(files.map(shrinkPickedFile));
      await examService.uploadPaper(id, target.studentId ?? null, shrunk, (r) => noteUpload(0, r));
      finishUploadFile(0);
      if (!target.studentId) {
        try { await paperService.remove(target.id); } catch { /* old row may already be gone */ }
      }
      setSuccess('New scan uploaded — recognition is processing.');
      await papers.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setUploading(false);
      setUpload(null);
    }
  };

  const doDelete = async (paper: StudentPaper) => {
    const label = paper.studentName || paper.originalName || `#${paper.id}`;
    const ok = await confirm({
      title: `Delete paper of ${label}?`,
      message: 'The uploaded file and its recognized answers will be removed. This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    setDelBusy(paper.id);
    setError(null);
    try {
      await paperService.remove(paper.id);
      setSuccess('Paper deleted.');
      await papers.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setDelBusy(null);
    }
  };

  const runChecker = async () => {
    setRunBusy(true);
    setError(null);
    try {
      const pendingPapers = rows.filter((p) => p.status === 'uploaded' || p.status === 'processing' || p.status === 'failed');
      if (pendingPapers.length === 0) await papers.reload();
      else await Promise.all(pendingPapers.map((p) => paperService.reprocess(p.id)));
      setSuccess(pendingPapers.length ? 'Recognition queued for pending papers.' : 'All papers are already processed.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRunBusy(false);
    }
  };

  const subjectCode = exam.data?.subject.split(/[-–]/)[0].trim() ?? '';
  const title = exam.data ? `${subjectCode} ${exam.data.examType} – ${exam.data.program} ${exam.data.section}` : 'Answered Papers';
  const assignNo = assignPaper ? rows.indexOf(assignPaper) + 1 : 0;
  const selectedName = unassignedStudents.find((s) => s.id === assignStudentId)?.name;

  return (
    <Screen refreshing={papers.loading} onRefresh={papers.reload}>
      <Title subtitle="Answered Papers  •  Scan and match student answer sheets" onBack={() => (router.canGoBack() ? router.back() : router.navigate('/exams' as Href))}>
        {title}
      </Title>
      <ErrorBanner message={exam.error ?? papers.error ?? error} onRetry={exam.error || papers.error ? papers.reload : undefined} />
      <SuccessBanner message={success} />
      {exam.data && !exam.data.answerKeyConfigured ? (
        <ErrorBanner message="The answer key is not configured yet. Papers can be uploaded, but scoring requires an answer key." />
      ) : null}

      {isTable ? (
        <View style={[styles.panel, styles.sources]}>
          <SourceBox
            icon="cloud-upload-outline"
            title={uploading ? 'Uploading…' : 'Upload Scanned Papers'}
            subtitle="PDF (multi-page OK), JPG, PNG  •  Batch upload allowed"
            action="Choose Files"
            onPress={browse}
            busy={uploading}
          />
          <SourceBox
            icon="camera-outline"
            title="Capture Papers (Camera)"
            subtitle="Scan every page of the sheet with your camera"
            action="Open Camera"
            onPress={() => setCameraOpen(true)}
            busy={uploading}
            solid
          />
        </View>
      ) : (
        <View style={[styles.panel, styles.quick]}>
          <Pressable accessibilityRole="button" onPress={browse} disabled={uploading} style={({ pressed }) => [styles.quickBtn, (pressed || uploading) && { opacity: 0.7 }]}>
            <Ionicons name="cloud-upload-outline" size={18} color={colors.primary} />
            <Text style={styles.quickText}>{uploading ? 'Uploading…' : 'Upload Files'}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setCameraOpen(true)} disabled={uploading} style={({ pressed }) => [styles.quickBtn, styles.quickSolid, pressed && { opacity: 0.85 }]}>
            <Ionicons name="camera-outline" size={18} color="#fff" />
            <Text style={[styles.quickText, { color: '#fff' }]}>Open Camera</Text>
          </Pressable>
        </View>
      )}

      {upload || pending ? <UploadPanel upload={upload} recognizing={!!pending} /> : null}

      <View style={styles.panel}>
        <View style={styles.listHead}>
          <View style={styles.listTitleRow}>
            <Ionicons name="document-text-outline" size={22} color={colors.primary} />
            <View style={{ flexShrink: 1 }}>
              <Text style={styles.panelTitle}>Scanned Papers</Text>
              <Text style={styles.meta}>
                {rows.length} papers  •  {matched} matched  •  {unmatched} need assignment  •  {notScanned} not scanned
              </Text>
            </View>
          </View>
          <View style={[styles.tools, !isTable && styles.toolsNarrow]}>
            <Pressable accessibilityRole="button" onPress={() => setFilterOpen(true)} style={styles.select}>
              <Text style={styles.selectText}>{FILTERS.find((f) => f.key === filter)?.label}</Text>
              <Ionicons name="chevron-down" size={16} color={colors.text} />
            </Pressable>
            <View style={styles.searchBox}>
              <Ionicons name="search" size={16} color={colors.textMuted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search records..."
                placeholderTextColor={colors.textMuted}
                style={styles.searchInput}
              />
            </View>
            {rows.length > 0 ? (
              <Pressable accessibilityRole="button" onPress={runChecker} disabled={runBusy} style={({ pressed }) => [styles.solidBtnSm, styles.runBtn, (pressed || runBusy) && { opacity: 0.7 }]}>
                <Ionicons name="play" size={13} color="#fff" />
                <Text style={styles.solidBtnSmText}>{runBusy ? 'Queuing…' : 'Run checker'}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {isTable ? (
          <View style={styles.table}>
            <View style={[styles.tr, styles.thead]}>
              <Text style={[styles.th, styles.colNo]}>#</Text>
              <Text style={[styles.th, styles.colId]}>Paper ID</Text>
              <Text style={[styles.th, styles.colStudent]}>Matched Student</Text>
              <Text style={[styles.th, styles.colRec]}>Recognition</Text>
              <Text style={[styles.th, styles.colStatus]}>Status</Text>
              <Text style={[styles.th, styles.colAction]}>Action</Text>
            </View>
            <View style={styles.tableBody}>
            {papers.loading && !papers.data ? (
              <Loading />
            ) : visible.length === 0 ? (
              <Empty filtered={rows.length > 0} />
            ) : (
              paged.map(({ paper, no }, i) => {
                const rec = recognitionOf(paper);
                return (
                  <View key={paper.id} style={[styles.tr, i === paged.length - 1 && { borderBottomWidth: 0 }]}>
                    <Text style={[styles.td, styles.colNo]}>{no}</Text>
                    <View style={styles.colId}>
                      <Text style={[styles.strong, !paper.studentNumber && { color: colors.danger }]} numberOfLines={1}>
                        {paper.studentNumber || paper.detectedStudentNumber || 'Not readable'}
                      </Text>
                      <Text style={styles.meta} numberOfLines={1}>{paper.originalName}</Text>
                      {rec.key === 'failed' && paper.processingMessage ? (
                        <Text style={styles.failMsg} numberOfLines={2}>{paper.processingMessage}</Text>
                      ) : null}
                    </View>
                    <View style={styles.colStudent}>
                      <StudentCell paper={paper} rosterLabel={rosterLabel} />
                    </View>
                    <View style={styles.colRec}>
                      <Badge label={rec.label} bg={rec.bg} fg={rec.fg} />
                    </View>
                    <View style={styles.colStatus}>
                      <MatchBadge paper={paper} />
                    </View>
                    <View style={styles.colAction}>
                      <ActionButton paper={paper} onAssign={() => openAssign(paper)} onDelete={() => void doDelete(paper)} deleting={delBusy === paper.id} onRescan={() => setRescanPaper(paper)} />
                    </View>
                  </View>
                );
              })
            )}
            </View>
          </View>
        ) : papers.loading && !papers.data ? (
          <Loading />
        ) : visible.length === 0 ? (
          <View style={styles.table}>
            <Empty filtered={rows.length > 0} />
          </View>
        ) : (
          <View style={{ gap: spacing.md }}>
            {paged.map(({ paper, no }) => {
              const rec = recognitionOf(paper);
              return (
                <View key={paper.id} style={styles.mCard}>
                  <View style={styles.mHead}>
                    <Text style={styles.mNo}>#{no}</Text>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.strong, !paper.studentNumber && { color: colors.danger }]} numberOfLines={1}>
                        {paper.studentNumber || paper.detectedStudentNumber || 'Not readable'}
                      </Text>
                      <Text style={styles.meta} numberOfLines={1}>{paper.originalName}</Text>
                      {rec.key === 'failed' && paper.processingMessage ? (
                        <Text style={styles.failMsg} numberOfLines={2}>{paper.processingMessage}</Text>
                      ) : null}
                    </View>
                    <MatchBadge paper={paper} />
                  </View>
                  <StudentCell paper={paper} rosterLabel={rosterLabel} />
                  <View style={styles.mFoot}>
                    <Badge label={rec.label} bg={rec.bg} fg={rec.fg} />
                    <ActionButton paper={paper} onAssign={() => openAssign(paper)} onDelete={() => void doDelete(paper)} deleting={delBusy === paper.id} onRescan={() => setRescanPaper(paper)} />
                  </View>
                </View>
              );
            })}
          </View>
        )}
        {visible.length > 0 ? (
          <Pagination page={safePage} lastPage={pageCount} total={visible.length} perPage={PAGE_SIZE} loading={papers.loading} onChange={setPage} />
        ) : null}
      </View>

      <Modal visible={filterOpen} transparent animationType="fade" onRequestClose={() => setFilterOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setFilterOpen(false)}>
          <Pressable style={styles.sheet}>
            <Text style={styles.sheetTitle}>Filter by status</Text>
            {FILTERS.map((f) => {
              const count = rows.filter((p) => matchesFilter(p, f.key)).length;
              const active = f.key === filter;
              return (
                <Pressable
                  key={f.key}
                  accessibilityRole="menuitem"
                  onPress={() => {
                    setFilter(f.key);
                    setFilterOpen(false);
                  }}
                  style={({ pressed }) => [styles.sheetItem, pressed && { backgroundColor: colors.background }]}
                >
                  <Text style={[styles.sheetItemText, active && { color: colors.primary, fontWeight: '700' }]}>{f.label}</Text>
                  <Text style={styles.meta}>{count}</Text>
                  {active ? <Ionicons name="checkmark" size={18} color={colors.primary} /> : <View style={{ width: 18 }} />}
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={!!assignPaper} transparent animationType="fade" onRequestClose={() => setAssignPaper(null)}>
        <Pressable style={styles.backdrop} onPress={() => setAssignPaper(null)}>
          <Pressable style={[styles.sheet, { maxWidth: 420 }]}>
            <View style={styles.sheetHead}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.sheetTitle, { paddingHorizontal: 0 }]}>Assign Paper #{assignNo}</Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {assignPaper?.studentNumber ? `Detected ID: ${assignPaper.studentNumber}` : assignPaper?.originalName}
                </Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => setAssignPaper(null)} hitSlop={8}>
                <Ionicons name="close" size={20} color={colors.textMuted} />
              </Pressable>
            </View>
            <View style={[styles.searchBox, styles.modalSearch]}>
              <Ionicons name="search" size={16} color={colors.textMuted} />
              <TextInput
                value={assignSearch}
                onChangeText={setAssignSearch}
                placeholder={`Search ${rosterLabel} roster...`}
                placeholderTextColor={colors.textMuted}
                style={styles.searchInput}
              />
            </View>
            <ScrollView style={{ maxHeight: 280 }}>
              {unassignedStudents.map((s) => {
                const sel = s.id === assignStudentId;
                return (
                  <Pressable key={s.id} accessibilityRole="button" onPress={() => setAssignStudentId(s.id)} style={[styles.rosterRow, sel && { backgroundColor: colors.primaryLight }]}>
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>{initials(s.name)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.strong} numberOfLines={1}>{s.name}</Text>
                      <Text style={styles.meta}>{s.studentNumber}</Text>
                    </View>
                    {sel ? <Ionicons name="checkmark-circle" size={20} color={colors.primary} /> : <View style={styles.radioOff} />}
                  </Pressable>
                );
              })}
              {unassignedStudents.length === 0 ? <Text style={[styles.meta, { padding: spacing.lg }]}>No unassigned students found.</Text> : null}
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              onPress={doAssign}
              disabled={!assignStudentId || assignBusy}
              style={[styles.solidBtn, styles.assignBtn, (!assignStudentId || assignBusy) && { opacity: 0.5 }]}
            >
              <Text style={styles.solidBtnText}>{assignBusy ? 'Assigning…' : selectedName ? `Assign to ${selectedName}` : 'Select a student'}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={!!rescanPaper && !cameraOpen} transparent animationType="fade" onRequestClose={() => setRescanPaper(null)}>
        <Pressable style={styles.backdrop} onPress={() => setRescanPaper(null)}>
          <Pressable style={styles.sheet}>
            <Text style={styles.sheetTitle}>Re-scan paper</Text>
            <Text style={[styles.meta, styles.sheetSub]} numberOfLines={1}>
              {rescanPaper?.studentName || rescanPaper?.originalName || 'Failed paper'} — replace it with a new scan.
            </Text>
            <Pressable
              accessibilityRole="menuitem"
              onPress={() => {
                void (async () => {
                  try {
                    await rescanFiles(await pickScans());
                  } catch (e) {
                    setError(errorMessage(e));
                  }
                })();
              }}
              style={({ pressed }) => [styles.sheetItem, pressed && { backgroundColor: colors.background }]}
            >
              <Ionicons name="cloud-upload-outline" size={18} color={colors.primary} />
              <Text style={styles.sheetItemText}>Upload Scanned Paper</Text>
              <Text style={styles.meta}>PDF / JPG / PNG</Text>
            </Pressable>
            <Pressable
              accessibilityRole="menuitem"
              onPress={() => setCameraOpen(true)}
              style={({ pressed }) => [styles.sheetItem, pressed && { backgroundColor: colors.background }]}
            >
              <Ionicons name="camera-outline" size={18} color={colors.primary} />
              <Text style={styles.sheetItemText}>Capture Papers (Camera)</Text>
              <Text style={styles.meta}>up to 5 pages</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <CameraCapture
        visible={cameraOpen}
        onClose={() => {
          setCameraOpen(false);
          setRescanPaper(null);
        }}
        onDone={(captured) => {
          setCameraOpen(false);
          if (rescanPaper) void rescanFiles(captured);
          else void uploadAsOnePaper(captured);
        }}
      />
    </Screen>
  );
}

function Empty({ filtered }: { filtered: boolean }) {
  return (
    <View style={styles.empty}>
      <Ionicons name="document-text-outline" size={36} color={colors.textMuted} />
      <Text style={styles.emptyTitle}>{filtered ? 'No matching papers' : 'No papers uploaded yet'}</Text>
      <Text style={styles.meta}>{filtered ? 'Try a different status or search.' : 'Upload or capture answer sheets to view them here.'}</Text>
    </View>
  );
}

export default function AnsweredPapersScreen() {
  return (
    <RoleGuard roles={['faculty']}>
      <AnsweredPapers />
    </RoleGuard>
  );
}

const shadow = {
  shadowColor: '#0B5C34',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 2,
};

const styles = StyleSheet.create({
  panel: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg, ...shadow },
  panelTitle: { fontSize: 18, fontWeight: '700', color: colors.text },

  progressPanel: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg, ...shadow },
  progressStage: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  progressLabel: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text },
  progressPct: { fontSize: 14, fontWeight: '700', color: colors.primary },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: colors.border, marginVertical: spacing.sm, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: colors.primary },
  progressShimmer: { position: 'absolute', top: 0, bottom: 0, width: 70, borderRadius: 4, backgroundColor: colors.primary, opacity: 0.55 },
  stageIdle: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.border },

  sources: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, padding: spacing.md },
  source: {
    flexGrow: 1,
    flexBasis: 300,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: '#B7DCC3',
    borderRadius: radius.md,
    backgroundColor: '#F7FBF8',
    padding: spacing.md,
  },
  quick: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md },
  quickBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 34, borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.surface },
  quickSolid: { backgroundColor: colors.primary },
  quickText: { fontSize: 13, fontWeight: '700', color: colors.primary },
  sourceIcon: { width: 38, height: 38, borderRadius: 999, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  sourceTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  sourceSub: { fontSize: 12, color: colors.textMuted, marginTop: 2 },

  solidBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, backgroundColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: spacing.xl, height: 34 },
  solidBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },
  outlineBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: spacing.md, height: 32 },
  outlineBtnText: { fontSize: 13, fontWeight: '700', color: colors.primary },
  solidBtnSm: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: spacing.md, height: 32 },
  solidBtnSmText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  runBtn: { height: 34 },

  listHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginBottom: spacing.lg },
  listTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  tools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, flexGrow: 1, justifyContent: 'flex-end' },
  toolsNarrow: { width: '100%', justifyContent: 'flex-start' },
  select: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing.md, height: 40, minWidth: 170 },
  selectText: { fontSize: 13, color: colors.text },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing.md, height: 40, flexGrow: 1, flexBasis: 200, maxWidth: 300 },
  searchInput: { flex: 1, fontSize: 13, color: colors.text, height: '100%', outlineStyle: 'none' } as object,

  table: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' },
  tableBody: {},
  tr: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border, gap: spacing.sm },
  thead: { backgroundColor: '#F4F6F8' },
  th: { fontSize: 12, fontWeight: '700', color: colors.text },
  td: { fontSize: 13, color: colors.text },
  colNo: { width: 32 },
  colId: { flex: 1.3, minWidth: 0 },
  colStudent: { flex: 2, minWidth: 0, paddingLeft: spacing.xl * 2 },
  colRec: { flex: 1.3, alignItems: 'flex-start' },
  colStatus: { flex: 1.1, alignItems: 'flex-start' },
  colAction: { width: 160, alignItems: 'flex-start' },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconBtn: { width: 30, height: 32, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.dangerLight, alignItems: 'center', justifyContent: 'center' },
  iconBtnPrimary: { borderColor: colors.primaryLight },

  strong: { fontSize: 13, fontWeight: '600', color: colors.text },
  meta: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  failMsg: { fontSize: 11, color: colors.danger, marginTop: 2 },
  studentCell: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  avatar: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 11, fontWeight: '800', color: colors.primaryDark },
  badge: { borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 4, maxWidth: '100%' },
  badgeText: { fontSize: 12, fontWeight: '700' },

  empty: { alignItems: 'center', paddingVertical: spacing.xl, paddingHorizontal: spacing.lg, gap: 4 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.text, marginTop: spacing.md },

  mCard: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md, gap: spacing.md },
  mHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  mNo: { fontSize: 13, fontWeight: '700', color: colors.textMuted, width: 30 },
  mFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },

  backdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.35)', alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  sheet: { width: '100%', maxWidth: 340, backgroundColor: colors.surface, borderRadius: radius.lg, paddingVertical: spacing.md, ...shadow },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  sheetTitle: { fontSize: 15, fontWeight: '700', color: colors.text, paddingHorizontal: spacing.lg, marginBottom: 4 },
  sheetSub: { paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
  sheetItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: 12 },
  sheetItemText: { flex: 1, fontSize: 14, color: colors.text },
  modalSearch: { flexGrow: 0, flexBasis: 'auto', maxWidth: undefined, marginHorizontal: spacing.lg, marginBottom: spacing.sm },
  rosterRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  radioOff: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: colors.border },
  assignBtn: { marginHorizontal: spacing.lg, marginTop: spacing.md },
});
