import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';

export type Column<T> = {
  key: string;
  title: string;
  render: (row: T) => ReactNode;
  width?: number;
  /** Flex ratio for non-fixed columns (defaults to 1). */
  flex?: number;
  /** Hide on the narrow (card) layout to keep mobile cards compact. */
  hideOnMobile?: boolean;
};

function Cell({ children }: { children: ReactNode }) {
  return typeof children === 'string' || typeof children === 'number' || children == null ? (
    <Text style={styles.cellText} numberOfLines={1}>{children === null || children === undefined || children === '' ? '—' : children}</Text>
  ) : (
    <>{children}</>
  );
}

/**
 * Responsive table: a horizontal table on wide screens and stacked cards on
 * phones. Rows are pressable when onRowPress is supplied.
 */
export function DataTable<T>({
  columns,
  rows,
  keyOf,
  onRowPress,
  scrollable = true,
}: {
  columns: Column<T>[];
  rows: T[];
  keyOf: (row: T) => string;
  onRowPress?: (row: T) => void;
  /** When false the table never scrolls horizontally; columns shrink to fit. */
  scrollable?: boolean;
}) {
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT - 200;

  if (!isWide) {
    return (
      <View>
        {rows.map((row) => (
          <Pressable key={keyOf(row)} disabled={!onRowPress} onPress={() => onRowPress?.(row)} style={styles.mobileCard}>
            {columns
              .filter((c) => !c.hideOnMobile)
              .map((column) => (
                <View key={column.key} style={styles.mobileRow}>
                  <Text style={styles.mobileLabel}>{column.title}</Text>
                  <View style={{ flex: 1 }}>
                    <Cell>{column.render(row)}</Cell>
                  </View>
                </View>
              ))}
          </Pressable>
        ))}
      </View>
    );
  }

  const tableBody = (
    <View style={{ flex: 1 }}>
      <View style={[styles.row, styles.headerRow]}>
        {columns.map((column) => (
          <View key={column.key} style={[styles.cell, column.width ? { width: column.width, flex: 0, minWidth: column.width, paddingHorizontal: spacing.sm } : column.flex ? { flex: column.flex } : null, !scrollable && !column.width && { minWidth: 0 }]}>
            <Text style={styles.headerText} numberOfLines={1}>{column.title}</Text>
          </View>
        ))}
      </View>
      {rows.map((row, index) => (
        <Pressable
          key={keyOf(row)}
          disabled={!onRowPress}
          onPress={() => onRowPress?.(row)}
          style={(state) => {
            // react-native-web adds `hovered` to the Pressable state.
            const hovered = (state as typeof state & { hovered?: boolean }).hovered;
            return [
              styles.row,
              index % 2 === 1 && { backgroundColor: '#FAFBFC' },
              (hovered || state.pressed) && onRowPress ? { backgroundColor: colors.primaryLight } : null,
            ];
          }}
        >
          {columns.map((column) => (
            <View key={column.key} style={[styles.cell, column.width ? { width: column.width, flex: 0, minWidth: column.width, paddingHorizontal: spacing.sm } : column.flex ? { flex: column.flex } : null, !scrollable && !column.width && { minWidth: 0 }]}>
              <Cell>{column.render(row)}</Cell>
            </View>
          ))}
        </Pressable>
      ))}
    </View>
  );

  if (!scrollable) {
    return <View style={styles.tableWrap}>{tableBody}</View>;
  }

  return (
    <ScrollView horizontal style={styles.tableWrap} contentContainerStyle={{ flexGrow: 1 }}>
      {tableBody}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  tableWrap: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface },
  row: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, minWidth: '100%' },
  headerRow: { backgroundColor: colors.primaryLight },
  cell: { flex: 1, minWidth: 110, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, justifyContent: 'center' },
  headerText: { fontWeight: '700', color: colors.primaryDark, fontSize: 13 },
  cellText: { color: colors.text, fontSize: 14 },
  mobileCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  mobileRow: { flexDirection: 'row', paddingVertical: 3, gap: spacing.sm },
  mobileLabel: { width: 110, color: colors.textMuted, fontSize: 13 },
});
