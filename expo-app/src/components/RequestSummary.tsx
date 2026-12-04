import { useState } from 'react';
import { Text, View } from 'react-native';

import { downloadProtectedFile } from '@/services/fileTransfer';
import { errorMessage } from '@/services/api';
import { printingRequestService } from '@/services/printingRequestService';
import type { PrintingRequest } from '@/services/types';
import { colors, spacing } from '@/theme';
import { formatBytes, formatCurrency, formatDate, formatDateTime, humanize } from '@/utils/format';
import { Button, Card, ErrorBanner, InfoRow, SectionTitle } from './ui';

export function RequestInfoCards({ request }: { request: PrintingRequest }) {
  const breakdown = request.costBreakdown;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
      <Card style={{ flexGrow: 1, flexBasis: 340 }}>
        <SectionTitle>Examination</SectionTitle>
        <InfoRow label="Request ID" value={request.requestNumber ?? `#${request.id}`} />
        {request.facultyName ? <InfoRow label="Faculty" value={request.facultyName} /> : null}
        <InfoRow label="Set" value={request.examTitle} />
        <InfoRow label="Subject" value={request.subject} />
        <InfoRow label="Exam type" value={request.examType} />
        <InfoRow label="Program" value={request.program} />
        <InfoRow label="Year / Section" value={`${request.yearLevel} – ${request.section}`} />
        <InfoRow label="Exam date" value={formatDate(request.examDate)} />
        <InfoRow label="Submitted" value={formatDateTime(request.submittedAt)} />
      </Card>
      <Card style={{ flexGrow: 1, flexBasis: 340 }}>
        <SectionTitle>Printing specifications</SectionTitle>
        <InfoRow label="Pages" value={request.pages} />
        <InfoRow label="Copies" value={request.copies} />
        <InfoRow label="Paper size" value={request.paperSize} />
        <InfoRow label="Paper type" value={request.paperType} />
        <InfoRow label="Printing mode" value={request.printingMode} />
        <InfoRow label="Printing layout" value={humanize(request.printingSides)} />
        <InfoRow label="Orientation" value={request.layout} />
        <InfoRow label="Instructions" value={request.additionalInstructions} />
      </Card>
      <Card style={{ flexGrow: 1, flexBasis: 340 }}>
        <SectionTitle>Cost estimate</SectionTitle>
        {breakdown ? (
          <>
            <InfoRow label="Applied rate" value={breakdown.rateName} />
            <InfoRow label="Pricing unit" value={humanize(breakdown.pricingUnit)} />
            <InfoRow label="Rate per unit" value={formatCurrency(breakdown.ratePerUnit)} />
            <InfoRow label="Total units" value={breakdown.totalUnits} />
          </>
        ) : null}
        <InfoRow
          label="Estimated total"
          value={<Text style={{ fontWeight: '700', color: colors.primary, fontSize: 16 }}>{formatCurrency(request.estimatedCost)}</Text>}
        />
      </Card>
    </View>
  );
}

export function RequestFiles({ request }: { request: PrintingRequest }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const files = request.files ?? [];

  const download = async (fileId: string, name: string) => {
    setBusy(fileId);
    setError(null);
    try {
      await downloadProtectedFile(printingRequestService.fileDownloadPath(request.id, fileId), name);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <SectionTitle>Documents</SectionTitle>
      <ErrorBanner message={error} />
      {files.length === 0 ? (
        <Text style={{ color: colors.textMuted }}>No documents uploaded yet.</Text>
      ) : (
        files.map((file) => (
          <View key={file.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border, gap: spacing.md }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '600', color: colors.text }}>{humanize(file.fileType)} (v{file.version})</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                {file.originalName} · {formatBytes(file.size)} · {formatDateTime(file.createdAt)}
              </Text>
            </View>
            <Button label="Download" variant="secondary" compact loading={busy === file.id} onPress={() => download(file.id, file.originalName)} />
          </View>
        ))
      )}
    </Card>
  );
}
