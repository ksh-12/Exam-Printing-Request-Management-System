// Palette taken from the Mindoro State University seal:
// deep green ring, golden sun, earth-brown map, leaf green.
export const colors = {
  primary: '#0E8A4A',
  primaryDark: '#0B5C34',
  primaryLight: '#E8F3EA',
  accent: '#F2B705',
  accentDark: '#C99400',
  earth: '#8A4B2A',
  leaf: '#3AA335',
  // EPRMS mockup palette
  sidebar: '#0B5C34',
  sidebarDark: '#074526',
  sidebarText: '#BFE3CE',
  navActive: 'rgba(255,255,255,0.14)',
  background: '#F1F5F4',
  surface: '#FFFFFF',
  border: '#E2E8F0',
  text: '#1C2430',
  navy: '#2B2A5C',
  textMuted: '#64748B',
  danger: '#DC2626',
  dangerLight: '#FDECEC',
  success: '#16A34A',
  successLight: '#DCFCE7',
  warning: '#B45309',
  warningLight: '#FEF3C7',
  info: '#2563EB',
  infoLight: '#DBEAFE',
  purple: '#7C3AED',
  purpleLight: '#EDE9FE',
  teal: '#00A3B8',
  amber: '#D97706',
  amberLight: '#FEF3C7',
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

export const radius = { sm: 6, md: 10, lg: 14 };

/** Screen width at which the persistent sidebar replaces the mobile menu. */
export const WIDE_BREAKPOINT = 900;

const statusPalette: Record<string, { bg: string; fg: string }> = {
  draft: { bg: '#ECEFF1', fg: '#455A64' },
  submitted: { bg: '#E3F2FD', fg: '#1565C0' },
  under_review: { bg: '#FFF8E1', fg: '#B26A00' },
  revision_required: { bg: '#FFF3E0', fg: '#E65100' },
  recommended_for_approval: { bg: '#E0F2F1', fg: '#0F766E' },
  returned: { bg: '#FDECEC', fg: '#C62828' },
  approved: { bg: '#E8F5E9', fg: '#2E7D32' },
  rejected: { bg: '#FDECEC', fg: '#C62828' },
  queued: { bg: '#E0F7FA', fg: '#00838F' },
  printing: { bg: '#E1F5FE', fg: '#0277BD' },
  completed: { bg: '#E8F5E9', fg: '#1B5E20' },
  released: { bg: '#F1F8E9', fg: '#33691E' },
  on_hold: { bg: '#FFF3E0', fg: '#E65100' },
  open: { bg: '#FDECEC', fg: '#C62828' },
  resolved: { bg: '#E8F5E9', fg: '#2E7D32' },
  active: { bg: '#E8F5E9', fg: '#2E7D32' },
  inactive: { bg: '#ECEFF1', fg: '#455A64' },
  uploaded: { bg: '#E3F2FD', fg: '#1565C0' },
  processing: { bg: '#E1F5FE', fg: '#0277BD' },
  processed: { bg: '#E8F5E9', fg: '#2E7D32' },
  needs_review: { bg: '#FFF8E1', fg: '#B26A00' },
  finalized: { bg: '#E8F5E9', fg: '#1B5E20' },
  failed: { bg: '#FDECEC', fg: '#C62828' },
  pending: { bg: '#ECEFF1', fg: '#455A64' },
  recorded: { bg: '#E8F5E9', fg: '#2E7D32' },
  void: { bg: '#ECEFF1', fg: '#455A64' },
  uncertain: { bg: '#FFF8E1', fg: '#B26A00' },
  multiple: { bg: '#FDECEC', fg: '#C62828' },
  blank: { bg: '#ECEFF1', fg: '#455A64' },
  answered: { bg: '#E8F5E9', fg: '#2E7D32' },
};

export function statusColors(status: string) {
  return statusPalette[status] ?? statusPalette.draft;
}
