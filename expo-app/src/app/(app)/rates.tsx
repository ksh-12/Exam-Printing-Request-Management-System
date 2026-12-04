import { useState } from 'react';
import { View } from 'react-native';

import { AppModal } from '@/components/AppModal';
import { DataTable } from '@/components/DataTable';
import { useDialog } from '@/components/Dialog';
import { RoleGuard } from '@/components/RoleGuard';
import {
  Button,
  ButtonRow,
  Checkbox,
  EmptyState,
  ErrorBanner,
  IconButton,
  Loading,
  Pagination,
  Screen,
  SelectField,
  StatusBadge,
  SuccessBanner,
  TextField,
  Title,
} from '@/components/ui';
import { PRICING_UNITS, PRINTING_MODES, PRINTING_SIDES } from '@/constants/options';
import { useApiData } from '@/hooks/useApiData';
import { ApiError, errorMessage } from '@/services/api';
import { printRateService, type PrintRateInput } from '@/services/printingService';
import type { PrintRate } from '@/services/types';
import { colors } from '@/theme';
import { formatCurrency, formatDate, humanize, isValidDate } from '@/utils/format';

type RateForm = {
  name: string;
  paperSize: string;
  paperType: string;
  printingMode: string;
  printingSides: string;
  pricingUnit: string;
  ratePerUnit: string;
  isActive: boolean;
  effectiveFrom: string;
  effectiveTo: string;
};

const EMPTY: RateForm = {
  name: '',
  paperSize: '',
  paperType: '',
  printingMode: '',
  printingSides: '',
  pricingUnit: 'per_page',
  ratePerUnit: '',
  isActive: true,
  effectiveFrom: '',
  effectiveTo: '',
};

function PrintingRates() {
  const { confirm } = useDialog();
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApiData(() => printRateService.list({ page }), [page], { key: `rates:${page}` });
  const [editing, setEditing] = useState<PrintRate | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const update = (key: Exclude<keyof RateForm, 'isActive'>) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const openForm = (rate?: PrintRate) => {
    setEditing(rate ?? null);
    setForm(
      rate
        ? {
            name: rate.name,
            paperSize: rate.paperSize,
            paperType: rate.paperType,
            printingMode: rate.printingMode,
            printingSides: rate.printingSides,
            pricingUnit: rate.pricingUnit,
            ratePerUnit: String(rate.ratePerUnit),
            isActive: rate.isActive,
            effectiveFrom: rate.effectiveFrom ?? '',
            effectiveTo: rate.effectiveTo ?? '',
          }
        : EMPTY,
    );
    setFieldErrors({});
    setFormError(null);
    setShowForm(true);
  };

  const save = async () => {
    const errors: Record<string, string> = {};
    (['name', 'paperSize', 'paperType', 'printingMode', 'printingSides', 'pricingUnit'] as const).forEach((k) => {
      if (!String(form[k]).trim()) errors[k] = 'This field is required.';
    });
    const rate = Number(form.ratePerUnit);
    if (!form.ratePerUnit || Number.isNaN(rate) || rate < 0) errors.ratePerUnit = 'Enter a valid amount (0 or more).';
    if (form.effectiveFrom && !isValidDate(form.effectiveFrom)) errors.effectiveFrom = 'Use YYYY-MM-DD.';
    if (form.effectiveTo && !isValidDate(form.effectiveTo)) errors.effectiveTo = 'Use YYYY-MM-DD.';
    if (form.effectiveFrom && form.effectiveTo && form.effectiveTo < form.effectiveFrom) errors.effectiveTo = 'End date must be after the start date.';
    setFieldErrors(errors);
    setFormError(null);
    if (Object.keys(errors).length) return;

    const input: PrintRateInput = {
      name: form.name.trim(),
      paperSize: form.paperSize.trim(),
      paperType: form.paperType.trim(),
      printingMode: form.printingMode,
      printingSides: form.printingSides,
      pricingUnit: form.pricingUnit as PrintRateInput['pricingUnit'],
      ratePerUnit: rate.toFixed(2),
      isActive: form.isActive,
      effectiveFrom: form.effectiveFrom || null,
      effectiveTo: form.effectiveTo || null,
    };

    setSaving(true);
    try {
      if (editing) await printRateService.update(editing.id, input);
      else await printRateService.create(input);
      setShowForm(false);
      setSuccess(editing ? 'Printing rate updated.' : 'Printing rate added.');
      await reload();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) setFieldErrors(e.fieldErrors());
      setFormError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (rate: PrintRate) => {
    if (!(await confirm({ title: `Delete "${rate.name}"?`, message: 'This rate will be removed from the list but kept in records. Rates used by existing requests are preserved in their pricing snapshot.', confirmLabel: 'Delete', destructive: true }))) return;
    try {
      await printRateService.remove(rate.id);
      setSuccess('Printing rate deleted.');
      await reload();
    } catch (e) {
      setFormError(errorMessage(e));
    }
  };

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Title subtitle="Business Center pricing used for cost estimates" right={<Button label="+ Add rate" onPress={() => openForm()} />}>
        Printing Rate Management
      </Title>
      <SuccessBanner message={success} />
      <ErrorBanner message={error} onRetry={reload} />

      <AppModal visible={showForm} onClose={() => setShowForm(false)} title={editing ? `Edit rate: ${editing.name}` : 'New printing rate'}>
        <ErrorBanner message={formError} />
        <TextField label="Rate name" required value={form.name} onChangeText={update('name')} placeholder="e.g. A4 Bond 70gsm B&W" error={fieldErrors.name} />
        <TextField label="Paper size" required value={form.paperSize} onChangeText={update('paperSize')} placeholder="e.g. A4, Letter, Legal" error={fieldErrors.paperSize} />
        <TextField label="Paper type" required value={form.paperType} onChangeText={update('paperType')} placeholder="e.g. Bond Paper 70gsm" error={fieldErrors.paperType} />
        <SelectField label="Printing mode" required options={PRINTING_MODES} value={form.printingMode} onChange={update('printingMode')} error={fieldErrors.printingMode} />
        <SelectField label="Printing layout" required options={PRINTING_SIDES} value={form.printingSides} onChange={update('printingSides')} error={fieldErrors.printingSides} />
        <SelectField label="Pricing unit" required options={PRICING_UNITS} value={form.pricingUnit} onChange={update('pricingUnit')} error={fieldErrors.pricingUnit} />
        <TextField label="Rate per unit (₱)" required keyboardType="decimal-pad" value={form.ratePerUnit} onChangeText={update('ratePerUnit')} error={fieldErrors.ratePerUnit} />
        <TextField label="Effective from" value={form.effectiveFrom} onChangeText={update('effectiveFrom')} placeholder="YYYY-MM-DD (optional)" error={fieldErrors.effectiveFrom} />
        <TextField label="Effective to" value={form.effectiveTo} onChangeText={update('effectiveTo')} placeholder="YYYY-MM-DD (optional)" error={fieldErrors.effectiveTo} />
        <Checkbox label="Active (used for new cost estimates)" checked={form.isActive} onChange={(v) => setForm((f) => ({ ...f, isActive: v }))} />
        <ButtonRow>
          <Button label={editing ? 'Save changes' : 'Add rate'} onPress={save} loading={saving} />
          <Button label="Cancel" variant="secondary" onPress={() => setShowForm(false)} />
        </ButtonRow>
      </AppModal>

      {loading && !data ? (
        <Loading />
      ) : data && data.data.length === 0 ? (
        <EmptyState title="No printing rates configured" message="Add rates so faculty can get cost estimates." />
      ) : data ? (
        <>
          <DataTable<PrintRate>
            rows={data.data}
            keyOf={(r) => r.id}
            columns={[
              { key: 'name', title: 'Name', render: (r) => r.name },
              { key: 'paper', title: 'Paper', render: (r) => `${r.paperSize} · ${r.paperType}` },
              { key: 'mode', title: 'Mode / Layout', render: (r) => `${r.printingMode} · ${humanize(r.printingSides)}` },
              { key: 'rate', title: 'Rate', width: 150, render: (r) => `${formatCurrency(r.ratePerUnit)} ${humanize(r.pricingUnit).toLowerCase()}` },
              { key: 'effective', title: 'Effective', hideOnMobile: true, render: (r) => `${formatDate(r.effectiveFrom)} – ${formatDate(r.effectiveTo)}` },
              { key: 'status', title: 'Status', width: 100, render: (r) => <StatusBadge status={r.isActive ? 'active' : 'inactive'} /> },
              {
                key: 'actions',
                title: '',
                width: 70,
                render: (r) => (
                  <View style={{ flexDirection: 'row', gap: 4 }}>
                    <IconButton icon="create-outline" label="Edit rate" onPress={() => openForm(r)} />
                    <IconButton icon="trash-outline" label="Delete rate" color={colors.danger} onPress={() => remove(r)} />
                  </View>
                ),
              },
            ]}
          />
          <Pagination page={data.meta.current_page} lastPage={data.meta.last_page} total={data.meta.total} loading={loading} onChange={setPage} />
        </>
      ) : null}
    </Screen>
  );
}

export default function PrintingRatesScreen() {
  return (
    <RoleGuard roles={['admin']}>
      <PrintingRates />
    </RoleGuard>
  );
}
