import { StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from '@/theme';

export type BarDatum = { label: string; value: number; color?: string };

/** Lightweight horizontal bar chart built from plain Views (works on web and native). */
export function BarChart({ data, formatValue = (v) => String(v), emptyText = 'No data for this period.' }: {
  data: BarDatum[];
  formatValue?: (value: number) => string;
  emptyText?: string;
}) {
  const max = Math.max(0, ...data.map((d) => d.value));
  if (data.length === 0 || max === 0) {
    return <Text style={{ color: colors.textMuted }}>{emptyText}</Text>;
  }
  return (
    <View>
      {data.map((d, i) => (
        <View key={`${d.label}-${i}`} style={styles.row}>
          <Text style={styles.label} numberOfLines={1}>
            {d.label}
          </Text>
          <View style={styles.track}>
            <View style={[styles.bar, { width: `${(d.value / max) * 100}%`, backgroundColor: d.color ?? colors.primary }]} />
          </View>
          <Text style={styles.value}>{formatValue(d.value)}</Text>
        </View>
      ))}
    </View>
  );
}

/** Vertical column chart for time series (e.g. monthly demand). */
export function ColumnChart({ data, height = 160 }: { data: BarDatum[]; height?: number }) {
  const max = Math.max(0, ...data.map((d) => d.value));
  if (data.length === 0 || max === 0) {
    return <Text style={{ color: colors.textMuted }}>No data for this period.</Text>;
  }
  return (
    <View style={[styles.columns, { height: height + 40 }]}>
      {data.map((d, i) => (
        <View key={`${d.label}-${i}`} style={styles.column}>
          <Text style={styles.columnValue}>{d.value}</Text>
          <View style={{ height, justifyContent: 'flex-end', width: '70%' }}>
            <View style={{ height: (d.value / max) * height, backgroundColor: d.color ?? colors.primary, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
          </View>
          <Text style={styles.columnLabel} numberOfLines={1}>
            {d.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm },
  label: { width: 130, color: colors.text, fontSize: 13, textTransform: 'capitalize' },
  track: { flex: 1, height: 14, backgroundColor: colors.background, borderRadius: 7, overflow: 'hidden' },
  bar: { height: '100%', borderRadius: 7 },
  value: { width: 80, textAlign: 'right', color: colors.text, fontWeight: '600', fontSize: 13 },
  columns: { flexDirection: 'row', alignItems: 'flex-end' },
  column: { flex: 1, alignItems: 'center' },
  columnValue: { fontSize: 11, color: colors.textMuted, marginBottom: 2 },
  columnLabel: { fontSize: 11, color: colors.textMuted, marginTop: 4 },
});
