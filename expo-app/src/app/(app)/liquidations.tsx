import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { AppModal } from '@/components/AppModal';
import { DataTable } from '@/components/DataTable';
import { useDialog } from '@/components/Dialog';
import { RoleGuard } from '@/components/RoleGuard';
import {
  Button,
  ButtonRow,
  Card,
  EmptyState,
  ErrorBanner,
  InfoRow,
  Loading,
  Pagination,
  Screen,
  SectionTitle,
  DropdownField,
  SelectField,
  StatCard,
  StatGrid,
  StatusBadge,
  SuccessBanner,
  Tabs,
  TextField,
  Title,
} from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useApiData } from '@/hooks/useApiData';
import { ApiError, errorMessage } from '@/services/api';
import { escapeHtml, printHtml } from '@/services/fileTransfer';
import { liquidationService, type EntryInput, type LiquidationEntryRow } from '@/services/liquidationService';
import { printingRequestService } from '@/services/printingRequestService';
import type { Liquidation, PrintingRequest } from '@/services/types';
import { colors, spacing } from '@/theme';
import { formatCurrency, formatDate, formatDateTime, humanize } from '@/utils/format';

const PAYMENT_METHODS = [
  { label: 'Cash', value: 'cash' },
  { label: 'GCash', value: 'gcash' },
  { label: 'Bank transfer', value: 'bank_transfer' },
  { label: 'Other', value: 'other' },
];

const EXPENSE_CATEGORIES = [
  { label: 'Supplies', value: 'supplies' },
  { label: 'Labor', value: 'labor' },
  { label: 'Utilities', value: 'utilities' },
  { label: 'Other', value: 'other' },
];

const STATUS_OPTIONS = [
  { label: 'All Status', value: '' },
  { label: 'Draft', value: 'draft' },
  { label: 'Submitted', value: 'submitted' },
  { label: 'Approved', value: 'approved' },
  { label: 'Returned', value: 'returned' },
];

const PERIOD_OPTIONS = [
  { label: 'All Dates', value: 'all' },
  { label: 'Today', value: 'today' },
  { label: 'This week', value: 'week' },
  { label: 'This month', value: 'month' },
];

type EntryForm = {
  type: 'collection' | 'expense';
  amount: string;
  paymentMethod: string;
  category: string;
  referenceNo: string;
  description: string;
};

const EMPTY_ENTRY: EntryForm = { type: 'collection', amount: '', paymentMethod: 'cash', category: 'supplies', referenceNo: '', description: '' };

function liquidationHtml(l: Liquidation) {
  const entries = (l.entries ?? [])
    .map(
      (e) => `<tr>
        <td>${escapeHtml(formatDate(e.entryDate) ?? '—')}</td>
        <td>${e.type === 'collection' ? 'Collection' : 'Expense'}</td>
        <td>${escapeHtml(e.type === 'collection' ? `Payment · ${humanize(e.paymentMethod ?? 'other')}` : `${humanize(e.category ?? 'other')} · ${e.description ?? ''}`)}${e.referenceNo ? ` · Ref ${escapeHtml(e.referenceNo)}` : ''}</td>
        <td style="text-align:right">${escapeHtml(formatCurrency(Number(e.amount)))}</td>
      </tr>`,
    )
    .join('');
  return `<html><head><meta charset="utf-8"><title>${escapeHtml(l.liquidationNumber)}</title>
  <style>body{font-family:Arial,sans-serif;padding:24px;color:#1c2430}h1{color:#0B6E3A;margin:0;font-size:20px}h2{margin:2px 0 14px;font-size:15px;font-weight:600}
  table{border-collapse:collapse;width:100%;margin:10px 0}td,th{border:1px solid #ccc;padding:6px 8px;text-align:left;font-size:13px}th{background:#E7F4EC}
  .meta td{border:none;padding:3px 0}.meta td:first-child{color:#666;width:140px}.tot td{border:none;font-weight:700;padding:4px 0}
  .sig{display:inline-block;width:240px;margin:60px 40px 0 0;border-top:1px solid #333;padding-top:4px;text-align:center;font-size:12px}</style></head>
  <body><h1>Mindoro State University – Exam Printing & Checker</h1><h2>Liquidation Voucher</h2>
  <table class="meta"><tr><td>Liquidation No.</td><td><b>${escapeHtml(l.liquidationNumber)}</b></td><td>Status</td><td><b>${escapeHtml(humanize(l.status))}</b></td></tr>
  <tr><td>Request</td><td>${escapeHtml(l.requestNumber ?? '—')} · ${escapeHtml(l.subject ?? '')}</td><td>Faculty / Payer</td><td>${escapeHtml(l.paidBy ?? '—')}</td></tr></table>
  <h3>Entries</h3>
  <table><tr><th>Date</th><th>Type</th><th>Details</th><th style="text-align:right">Amount</th></tr>${entries || '<tr><td colspan="4" style="text-align:center;color:#777">No entries</td></tr>'}</table>
  <table class="tot"><tr><td style="width:70%">Collected</td><td style="text-align:right">${escapeHtml(formatCurrency(l.collected))}</td></tr>
  <tr><td>Expenses</td><td style="text-align:right">${escapeHtml(formatCurrency(l.expenses))}</td></tr>
  <tr><td style="border-top:1px solid #333">Balance</td><td style="border-top:1px solid #333;text-align:right">${escapeHtml(formatCurrency(l.balance))}</td></tr></table>
  ${l.remarks ? `<p style="font-size:12px;color:#555">Remarks: ${escapeHtml(l.remarks)}</p>` : ''}
  <div class="sig">Prepared by${l.preparedBy ? `<br><b>${escapeHtml(l.preparedBy)}</b>` : ''}</div>
  <div class="sig">Approved by${l.approvedBy ? `<br><b>${escapeHtml(l.approvedBy)}</b>` : ''}</div>
  <p style="font-size:11px;color:#666;margin-top:40px">Generated ${escapeHtml(new Date().toLocaleString())}</p></body></html>`;
}

function liquidationListHtml(rows: Liquidation[], periodLabel: string, statusLabel: string) {
  const body = rows
    .map(
      (r) => `<tr>
        <td>${escapeHtml(r.liquidationNumber)}</td><td>${escapeHtml(r.requestNumber ?? '—')}</td>
        <td>${escapeHtml(r.paidBy ?? '—')}</td><td>${escapeHtml(r.subject ?? '—')}</td>
        <td style="text-align:right">${escapeHtml(formatCurrency(r.collected))}</td>
        <td style="text-align:right">${escapeHtml(formatCurrency(r.expenses))}</td>
        <td style="text-align:right">${escapeHtml(formatCurrency(r.balance))}</td>
        <td>${escapeHtml(humanize(r.status))}</td>
      </tr>`,
    )
    .join('');
  const t = rows.reduce((a, r) => ({ c: a.c + r.collected, e: a.e + r.expenses, b: a.b + r.balance }), { c: 0, e: 0, b: 0 });
  return `<html><head><meta charset="utf-8"><title>Liquidation Report</title>
  <style>body{font-family:Arial,sans-serif;padding:24px;color:#1c2430}h1{color:#0B6E3A;margin:0;font-size:20px}h2{margin:2px 0 14px;font-size:15px;font-weight:600}
  table{border-collapse:collapse;width:100%;margin:10px 0}td,th{border:1px solid #ccc;padding:6px 8px;text-align:left;font-size:13px}th{background:#E7F4EC}
  tr.tot td{font-weight:700;background:#F2F7F4}</style></head>
  <body><h1>Mindoro State University – Exam Printing & Checker</h1><h2>Liquidation Report</h2>
  <p style="font-size:12px;color:#555">Period: ${escapeHtml(periodLabel)} · Status: ${escapeHtml(statusLabel)} · ${rows.length} record(s)</p>
  <table><tr><th>Liquidation No.</th><th>Request ID</th><th>Faculty / Payer</th><th>Subject / Exam</th><th style="text-align:right">Collected</th><th style="text-align:right">Expenses</th><th style="text-align:right">Balance</th><th>Status</th></tr>
  ${body || '<tr><td colspan="8" style="text-align:center;color:#777">No records</td></tr>'}
  <tr class="tot"><td colspan="4">TOTALS</td><td style="text-align:right">${escapeHtml(formatCurrency(t.c))}</td><td style="text-align:right">${escapeHtml(formatCurrency(t.e))}</td><td style="text-align:right">${escapeHtml(formatCurrency(t.b))}</td><td></td></tr></table>
  <p style="font-size:11px;color:#666;margin-top:24px">Generated ${escapeHtml(new Date().toLocaleString())}</p></body></html>`;
}

function Liquidations() {
  const { confirm } = useDialog();
  const { user } = useAuth();
  const canManage = user?.role === 'staff';
  const canApprove = user?.role === 'admin';

  const [tab, setTab] = useState<'records' | 'collection' | 'expense'>('records');
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [period, setPeriod] = useState('all');
  const [applied, setApplied] = useState('');

  const list = useApiData(
    () =>
      tab === 'records'
        ? liquidationService.list({ page, perPage: 10, status: status || undefined, period, search: applied || undefined })
        : Promise.resolve(null),
    [page, status, period, applied, tab],
    { key: `liquidations:${page}:${status}:${period}:${applied}` },
  );
  const entryList = useApiData(
    () =>
      tab === 'records'
        ? Promise.resolve(null)
        : liquidationService.entries({ page, perPage: 10, type: tab, search: applied || undefined }),
    [page, applied, tab],
    { key: `liquidations:entries:${tab}:${page}:${applied}` },
  );
  const summary = useApiData(() => liquidationService.summary(), [], { key: 'liquidations:summary' });

  const [showForm, setShowForm] = useState(false);
  const [formRequestId, setFormRequestId] = useState('');
  const [formRemarks, setFormRemarks] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [requests, setRequests] = useState<PrintingRequest[] | null>(null);

  const [detail, setDetail] = useState<Liquidation | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [entryForm, setEntryForm] = useState<EntryForm>(EMPTY_ENTRY);
  const [entryError, setEntryError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [returnReason, setReturnReason] = useState('');

  const reloadAll = async () => {
    await Promise.all([list.reload(), entryList.reload(), summary.reload()]);
  };

  const openForm = () => {
    setFormRequestId('');
    setFormRemarks('');
    setFieldErrors({});
    setFormError(null);
    setShowForm(true);
    if (!requests) {
      printingRequestService
        .list({ perPage: 100, status: 'released', sort: '-createdAt' })
        .then((r) => setRequests(r.data))
        .catch(() => setRequests([]));
    }
  };

  const save = async () => {
    if (!formRequestId) {
      setFieldErrors({ requestId: 'Select a printing request.' });
      return;
    }
    setFieldErrors({});
    setFormError(null);
    setSaving(true);
    try {
      const created = await liquidationService.create({ requestId: formRequestId, remarks: formRemarks.trim() || null });
      setShowForm(false);
      setSuccess(`${created.liquidationNumber} created as draft — add collection and expense entries.`);
      await reloadAll();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) setFieldErrors(e.fieldErrors());
      setFormError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (l: Liquidation) => {
    setDetail(l);
    setDetailLoading(true);
    setEntryForm(EMPTY_ENTRY);
    setEntryError(null);
    setReturnReason('');
    try {
      setDetail(await liquidationService.show(l.id));
    } catch {
      /* keep list-level data */
    } finally {
      setDetailLoading(false);
    }
  };

  const refreshDetail = async (id: string) => {
    setDetail(await liquidationService.show(id));
    await reloadAll();
  };

  const addEntry = async () => {
    if (!detail) return;
    const amount = Number(entryForm.amount);
    if (!entryForm.amount || Number.isNaN(amount) || amount <= 0) {
      setEntryError('Enter a valid amount.');
      return;
    }
    if (entryForm.type === 'expense' && !entryForm.description.trim()) {
      setEntryError('Describe the expense.');
      return;
    }
    setEntryError(null);
    setActionBusy('entry');
    try {
      const input: EntryInput = {
        type: entryForm.type,
        amount,
        paymentMethod: entryForm.paymentMethod || null,
        category: entryForm.type === 'expense' ? entryForm.category : null,
        referenceNo: entryForm.referenceNo.trim() || null,
        description: entryForm.description.trim() || null,
      };
      setDetail(await liquidationService.addEntry(detail.id, input));
      setEntryForm(EMPTY_ENTRY);
      await reloadAll();
    } catch (e) {
      setEntryError(errorMessage(e));
    } finally {
      setActionBusy(null);
    }
  };

  const removeEntry = async (entryId: string) => {
    if (!detail) return;
    try {
      setDetail(await liquidationService.removeEntry(detail.id, entryId));
      await reloadAll();
    } catch (e) {
      setEntryError(errorMessage(e));
    }
  };

  const workflow = async (key: string, label: string, action: () => Promise<Liquidation>) => {
    if (!detail) return;
    if (!(await confirm({ title: `${label}?`, message: `This will ${label.toLowerCase()} ${detail.liquidationNumber}.`, confirmLabel: label, destructive: key === 'return' || key === 'delete' }))) return;
    setActionBusy(key);
    try {
      const updated = await action();
      setDetail(updated);
      setSuccess(`${detail.liquidationNumber} ${key === 'submit' ? 'submitted for approval' : key === 'approve' ? 'approved' : key === 'return' ? 'returned' : 'deleted'}.`);
      if (key === 'delete') setDetail(null);
      await reloadAll();
    } catch (e) {
      setEntryError(errorMessage(e));
    } finally {
      setActionBusy(null);
    }
  };

  const printRecord = async (l: Liquidation) => {
    setActionBusy(`print:${l.id}`);
    setListError(null);
    try {
      const full = l.entries ? l : await liquidationService.show(l.id);
      await printHtml(liquidationHtml(full));
    } catch (e) {
      setListError(errorMessage(e));
    } finally {
      setActionBusy(null);
    }
  };

  const printList = async () => {
    setActionBusy('print:list');
    setListError(null);
    try {
      const filters = { perPage: 50, status: status || undefined, period, search: applied || undefined };
      const all: Liquidation[] = [];
      let res = await liquidationService.list({ page: 1, ...filters });
      all.push(...res.data);
      for (let p = 2; p <= res.meta.last_page; p++) {
        res = await liquidationService.list({ page: p, ...filters });
        all.push(...res.data);
      }
      const periodLabel = PERIOD_OPTIONS.find((o) => o.value === period)?.label ?? 'All Dates';
      const statusLabel = status ? (STATUS_OPTIONS.find((o) => o.value === status)?.label ?? status) : 'All Status';
      await printHtml(liquidationListHtml(all, periodLabel, statusLabel));
    } catch (e) {
      setListError(errorMessage(e));
    } finally {
      setActionBusy(null);
    }
  };

  const editable = detail?.status === 'draft' || detail?.status === 'returned';
  const active = tab === 'records' ? list : entryList;
  const rows = (active.data?.data ?? []) as (Liquidation | LiquidationEntryRow)[];

  return (
    <Screen refreshing={active.loading || summary.loading} onRefresh={reloadAll}>
      <Title
        subtitle="Track faculty payments, expenses, and liquidation records."
        searchPlaceholder="Search by reference, faculty, or subject…"
        onSearch={(q) => {
          setPage(1);
          setApplied(q);
        }}
        right={canManage ? (
          <Pressable accessibilityRole="button" onPress={openForm} style={styles.newBtn}>
            <Text style={styles.newBtnText}>+ New Liquidation</Text>
          </Pressable>
        ) : undefined}
      >
        Liquidation Management
      </Title>
      <SuccessBanner message={success} />

      <StatGrid>
        <StatCard compact label="Total Collected" value={formatCurrency(summary.data?.totalCollected ?? 0)} tone="primary" icon="cash-outline" />
        <StatCard compact label="Total Expenses" value={formatCurrency(summary.data?.totalExpenses ?? 0)} tone="warning" icon="receipt-outline" />
        <StatCard compact label="Balance to Reconcile" value={formatCurrency(summary.data?.balance ?? 0)} tone="info" icon="wallet-outline" />
      </StatGrid>

      <View style={styles.panel}>
        <Tabs
          tabs={[
            { key: 'records', label: 'Liquidation Records' },
            { key: 'collection', label: 'Collections' },
            { key: 'expense', label: 'Expenses' },
          ]}
          value={tab}
          onChange={(v) => {
            setPage(1);
            setTab(v as typeof tab);
          }}
        />
        <View style={styles.filterRow}>
        <View style={{ flex: 1, minWidth: 150 }}>
          <DropdownField compact icon="calendar-outline" options={PERIOD_OPTIONS} value={period} onChange={(v) => { setPage(1); setPeriod(v); }} displayValue={period === 'all' ? '' : PERIOD_OPTIONS.find((o) => o.value === period)?.label} placeholder="Select date range" />
        </View>
        {tab === 'records' ? (
          <View style={{ flex: 1, minWidth: 150 }}>
            <DropdownField compact icon="pricetag-outline" options={STATUS_OPTIONS} value={status} onChange={(v) => { setPage(1); setStatus(v); }} displayValue={status ? STATUS_OPTIONS.find((o) => o.value === status)?.label : ''} placeholder="All Status" />
          </View>
        ) : null}
        {tab === 'records' ? (
          <Pressable accessibilityRole="button" onPress={printList} disabled={actionBusy === 'print:list'} style={[styles.printBtn, actionBusy === 'print:list' && { opacity: 0.6 }]}>
            <Ionicons name="print-outline" size={14} color={colors.primary} />
            <Text style={styles.printBtnText}>{actionBusy === 'print:list' ? 'Printing…' : 'Print'}</Text>
          </Pressable>
        ) : null}
      </View>
      <ErrorBanner message={active.error ?? listError} onRetry={active.reload} />

      {active.loading && !active.data ? (
        <Loading />
      ) : active.data && rows.length === 0 ? (
        <EmptyState title="No records found" message="Create a liquidation record to track payments and expenses." />
      ) : active.data ? (
        <>
          {tab === 'records' ? (
            <DataTable<Liquidation>
              rows={rows as Liquidation[]}
              keyOf={(r) => r.id}
              scrollable={false}
              columns={[
                { key: 'liq', title: 'Liquidation No.', width: 140, render: (r) => <Text style={styles.mono}>{r.liquidationNumber}</Text> },
                { key: 'req', title: 'Request ID', width: 150, render: (r) => <Text style={styles.requestNumber}>{r.requestNumber}</Text> },
                { key: 'payer', title: 'Faculty / Payer', render: (r) => r.paidBy ?? '—' },
                { key: 'subj', title: 'Subject / Exam', hideOnMobile: true, render: (r) => r.subject ?? '—' },
                { key: 'col', title: 'Collected', width: 105, render: (r) => <Text style={styles.money}>{formatCurrency(r.collected)}</Text> },
                { key: 'exp', title: 'Expenses', width: 105, hideOnMobile: true, render: (r) => formatCurrency(r.expenses) },
                { key: 'bal', title: 'Balance', width: 105, render: (r) => <Text style={styles.money}>{formatCurrency(r.balance)}</Text> },
                { key: 'status', title: 'Status', width: 110, render: (r) => <StatusBadge status={r.status} /> },
                {
                  key: 'act',
                  title: 'Action',
                  width: 140,
                  render: (r) => (
                    <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'center' }}>
                      <Pressable accessibilityRole="button" accessibilityLabel="View" onPress={() => openDetail(r)} style={styles.viewBtn}>
                        <Ionicons name="eye-outline" size={13} color={colors.primary} />
                        <Text style={styles.viewBtnText}>View</Text>
                      </Pressable>
                      <Pressable accessibilityRole="button" accessibilityLabel="Print" onPress={() => printRecord(r)} disabled={actionBusy === `print:${r.id}`} style={styles.viewBtn}>
                        <Ionicons name="print-outline" size={13} color={colors.primary} />
                      </Pressable>
                    </View>
                  ),
                },
              ]}
            />
          ) : (
            <DataTable<LiquidationEntryRow>
              rows={rows as LiquidationEntryRow[]}
              keyOf={(r) => r.id}
              scrollable={false}
              columns={[
                { key: 'liq', title: 'Liquidation No.', width: 140, render: (r) => <Text style={styles.mono}>{r.liquidationNumber}</Text> },
                { key: 'req', title: 'Request ID', width: 150, render: (r) => <Text style={styles.requestNumber}>{r.requestNumber}</Text> },
                { key: 'payer', title: 'Faculty / Payer', render: (r) => r.paidBy ?? '—' },
                { key: 'desc', title: tab === 'collection' ? 'Payment' : 'Category / Details', render: (r) => (tab === 'collection' ? humanize(r.paymentMethod ?? 'other') : `${humanize(r.category ?? 'other')} · ${r.description ?? ''}`) },
                { key: 'ref', title: 'Reference', width: 120, hideOnMobile: true, render: (r) => r.referenceNo ?? '—' },
                { key: 'amt', title: 'Amount', width: 110, render: (r) => <Text style={styles.money}>{formatCurrency(r.amount)}</Text> },
                { key: 'date', title: 'Date', width: 110, hideOnMobile: true, render: (r) => formatDate(r.entryDate) },
              ]}
            />
          )}
          <Pagination page={active.data.meta.current_page} lastPage={active.data.meta.last_page} total={active.data.meta.total} perPage={active.data.meta.per_page} loading={active.loading} onChange={setPage} />
        </>
      ) : null}
      </View>

      <AppModal visible={showForm} onClose={() => setShowForm(false)} title="New liquidation record">
        <ErrorBanner message={formError} />
        <DropdownField
          label="Printing request"
          required
          options={(requests ?? []).map((r) => ({ label: `${r.requestNumber ?? `#${r.id}`} — ${r.subject} (${r.facultyName ?? 'Faculty'})`, value: r.id }))}
          value={formRequestId}
          onChange={setFormRequestId}
          error={fieldErrors.requestId}
          placeholder={requests === null ? 'Loading requests…' : requests.length === 0 ? 'No claimed requests yet' : 'Select a request'}
        />
        <TextField label="Remarks" value={formRemarks} onChangeText={setFormRemarks} placeholder="Optional notes for this liquidation" multiline />
        <ButtonRow>
          <Button label="Create draft" onPress={save} loading={saving} />
          <Button label="Cancel" variant="secondary" onPress={() => setShowForm(false)} />
        </ButtonRow>
      </AppModal>

      <AppModal visible={!!detail} onClose={() => setDetail(null)} title={detail ? `${detail.liquidationNumber} — ${humanize(detail.status)}` : 'Liquidation'} wide>
        {detail ? (
          detailLoading ? (
            <Loading />
          ) : (
            <>
              <ButtonRow>
                <Button label="Print voucher" compact variant="secondary" onPress={() => printRecord(detail)} loading={actionBusy === `print:${detail.id}`} />
              </ButtonRow>
              <InfoRow label="Request" value={`${detail.requestNumber ?? '—'} · ${detail.subject ?? ''}`} />
              <InfoRow label="Faculty / Payer" value={detail.paidBy ?? '—'} />
              <InfoRow label="Status" value={<StatusBadge status={detail.status} />} />
              <InfoRow label="Collected" value={formatCurrency(detail.collected)} />
              <InfoRow label="Expenses" value={formatCurrency(detail.expenses)} />
              <InfoRow label="Balance" value={formatCurrency(detail.balance)} />
              <InfoRow label="Prepared by" value={detail.preparedBy ?? '—'} />
              {detail.approvedBy ? <InfoRow label="Approved by" value={`${detail.approvedBy} · ${formatDateTime(detail.approvedAt)}`} /> : null}
              {detail.returnReason ? <InfoRow label="Return reason" value={detail.returnReason} /> : null}
              {detail.remarks ? <InfoRow label="Remarks" value={detail.remarks} /> : null}

              <SectionTitle>Entries</SectionTitle>
              {(detail.entries ?? []).length === 0 ? (
                <Text style={styles.muted}>No entries yet — add collections and expenses below.</Text>
              ) : (
                (detail.entries ?? []).map((e) => (
                  <View key={e.id} style={styles.entryRow}>
                    <Ionicons name={e.type === 'collection' ? 'arrow-down-circle' : 'arrow-up-circle'} size={18} color={e.type === 'collection' ? colors.success : colors.danger} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.entryDesc}>
                        {e.type === 'collection' ? `Payment · ${humanize(e.paymentMethod ?? 'other')}` : `${humanize(e.category ?? 'other')} · ${e.description ?? ''}`}
                        {e.referenceNo ? ` · Ref ${e.referenceNo}` : ''}
                      </Text>
                      <Text style={styles.entryMeta}>{formatDate(e.entryDate)}{e.createdBy ? ` · ${e.createdBy}` : ''}</Text>
                    </View>
                    <Text style={styles.money}>{formatCurrency(e.amount)}</Text>
                    {editable ? (
                      <Pressable accessibilityLabel="Remove entry" onPress={() => removeEntry(e.id)} hitSlop={8}>
                        <Ionicons name="trash-outline" size={15} color={colors.danger} />
                      </Pressable>
                    ) : null}
                  </View>
                ))
              )}

              {canManage && editable ? (
                <Card style={styles.entryForm}>
                  <ErrorBanner message={entryError} />
                  <SelectField
                    label="Entry type"
                    options={[
                      { label: 'Collection (payment received)', value: 'collection' },
                      { label: 'Expense (cost incurred)', value: 'expense' },
                    ]}
                    value={entryForm.type}
                    onChange={(v) => setEntryForm((f) => ({ ...f, type: v as EntryForm['type'] }))}
                  />
                  {entryForm.type === 'collection' ? (
                    <SelectField label="Payment method" options={PAYMENT_METHODS} value={entryForm.paymentMethod} onChange={(v) => setEntryForm((f) => ({ ...f, paymentMethod: v }))} />
                  ) : (
                    <SelectField label="Expense category" options={EXPENSE_CATEGORIES} value={entryForm.category} onChange={(v) => setEntryForm((f) => ({ ...f, category: v }))} />
                  )}
                  <TextField label="Amount (₱)" required keyboardType="decimal-pad" value={entryForm.amount} onChangeText={(v) => setEntryForm((f) => ({ ...f, amount: v }))} />
                  {entryForm.type === 'collection' ? (
                    <TextField label="Reference no." value={entryForm.referenceNo} onChangeText={(v) => setEntryForm((f) => ({ ...f, referenceNo: v }))} placeholder="OR / GCash reference (optional)" />
                  ) : (
                    <TextField label="Description" required value={entryForm.description} onChangeText={(v) => setEntryForm((f) => ({ ...f, description: v }))} placeholder="e.g. Bond paper (A4, 5 reams)" />
                  )}
                  <Button label="Add entry" compact onPress={addEntry} loading={actionBusy === 'entry'} />
                </Card>
              ) : null}

              {canManage ? (
                <ButtonRow>
                  {editable ? <Button label="Submit for approval" onPress={() => workflow('submit', 'Submit for approval', () => liquidationService.submit(detail.id))} loading={actionBusy === 'submit'} /> : null}
                  {detail.status === 'draft' ? <Button label="Delete draft" variant="secondary" onPress={() => workflow('delete', 'Delete', async () => { await liquidationService.remove(detail.id); return detail; })} loading={actionBusy === 'delete'} /> : null}
                </ButtonRow>
              ) : null}

              {canApprove && detail.status === 'submitted' ? (
                <>
                  <TextField label="Return reason (required to return)" value={returnReason} onChangeText={setReturnReason} placeholder="Why is this record being returned?" />
                  <ButtonRow>
                    <Button label="Approve" onPress={() => workflow('approve', 'Approve', () => liquidationService.approve(detail.id))} loading={actionBusy === 'approve'} />
                    <Button label="Return" variant="danger" onPress={() => workflow('return', 'Return', () => liquidationService.sendBack(detail.id, returnReason.trim() || 'Returned for correction'))} loading={actionBusy === 'return'} />
                  </ButtonRow>
                </>
              ) : null}
            </>
          )
        ) : null}
      </AppModal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: spacing.sm },
  filterRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', flexWrap: 'wrap', marginBottom: spacing.xs },
  mono: { fontWeight: '600', color: colors.text, fontSize: 13 },
  requestNumber: { color: colors.primary, fontWeight: '700', fontSize: 13 },
  money: { fontWeight: '700', color: colors.text },
  muted: { color: colors.textMuted, fontSize: 13 },
  viewBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'center', gap: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 6, backgroundColor: colors.surface, paddingHorizontal: 10, paddingVertical: 5 },
  viewBtnText: { color: colors.primary, fontSize: 12, fontWeight: '600' },
  newBtn: { backgroundColor: colors.primary, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5 },
  newBtnText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  printBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.primary, borderRadius: 6, backgroundColor: colors.surface, paddingHorizontal: 12, paddingVertical: 6 },
  printBtnText: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  entryRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.border },
  entryDesc: { color: colors.text, fontSize: 13, fontWeight: '600' },
  entryMeta: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
  entryForm: { marginTop: spacing.sm, backgroundColor: '#FAFBFC' },
});

export default function LiquidationsScreen() {
  return (
    <RoleGuard roles={['staff', 'admin']}>
      <Liquidations />
    </RoleGuard>
  );
}
