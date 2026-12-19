import { readonly, ref } from 'vue';

export type AppearanceMode = 'light' | 'dark';

export interface AppearancePalette {
  id: string;
  name: string;
  color: string;
  hover?: string;
}

export const APPEARANCE_STORAGE_KEY = 'doccrm.appearance.v1';

export const appearancePalettes: readonly AppearancePalette[] = [
  { id: 'doccrm-blue', name: '品牌蓝', color: '#1769E0', hover: '#168CE6' },
  { id: 'tdesign-blue', name: '经典蓝', color: '#1677FF' },
  { id: 'cyan', name: '青蓝', color: '#0891B2' },
  { id: 'green', name: '活力绿', color: '#16A34A' },
  { id: 'orange', name: '活力橙', color: '#D97706' },
  { id: 'red', name: '珊瑚红', color: '#E5484D' },
  { id: 'purple', name: '优雅紫', color: '#722ED1' },
  { id: 'magenta', name: '玫瑰紫', color: '#C026D3' },
];

const mode = ref<AppearanceMode>('light');
const paletteId = ref('doccrm-blue');

function blendHex(foreground: string, background: string, weight: number): string {
  const parse = (value: string) => {
    const normalized = value.replace('#', '');
    return [0, 2, 4].map((offset) => Number.parseInt(normalized.slice(offset, offset + 2), 16));
  };
  const front = parse(foreground);
  const back = parse(background);
  const channels = front.map((channel, index) =>
    Math.round(channel * weight + back[index] * (1 - weight)),
  );
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

function relativeLuminance(color: string): number {
  const channels = [0, 2, 4].map(
    (offset) => Number.parseInt(color.slice(offset + 1, offset + 3), 16) / 255,
  );
  const linear = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function accessibleBrandAction(color: string): string {
  // Keep white text legible on primary actions for every selectable palette.
  for (let weight = 0; weight <= 0.4; weight += 0.04) {
    const candidate = blendHex('#000000', color, weight);
    if (contrastRatio(candidate, '#ffffff') >= 4.5) return candidate;
  }
  return blendHex('#000000', color, 0.44);
}

function persistAppearance(): void {
  try {
    window.localStorage.setItem(
      APPEARANCE_STORAGE_KEY,
      JSON.stringify({ mode: mode.value, paletteId: paletteId.value }),
    );
  } catch {
    // Theme changes remain active for this session if browser storage is unavailable.
  }
}

function applyAppearance(): void {
  if (typeof document === 'undefined') return;

  const root = document.documentElement;
  const palette =
    appearancePalettes.find((item) => item.id === paletteId.value) ?? appearancePalettes[0];
  const isDark = mode.value === 'dark';

  // A selected palette is an accent, not a page background. Keep the light
  // theme surfaces close to neutral and use the palette only as a soft tint.
  const hover = palette.hover ?? blendHex('#000000', palette.color, 0.08);
  const active = blendHex('#000000', palette.color, 0.16);
  const brandSoft = isDark
    ? blendHex(palette.color, '#111c2e', 0.22)
    : blendHex(palette.color, '#ffffff', 0.08);
  const brandSoftHover = isDark
    ? blendHex(palette.color, '#17243a', 0.3)
    : blendHex(palette.color, '#ffffff', 0.13);
  const brandBorder = isDark
    ? blendHex(palette.color, '#2a3a51', 0.48)
    : blendHex(palette.color, '#ffffff', 0.24);
  const brandStrong = blendHex('#000000', palette.color, 0.2);
  const brandOnDark = blendHex('#ffffff', palette.color, 0.28);
  const brandAction = accessibleBrandAction(palette.color);
  const brandActionHover = blendHex('#000000', brandAction, 0.08);
  const brandActionActive = blendHex('#000000', brandAction, 0.16);
  const paletteShades = isDark
    ? [
        blendHex(palette.color, '#111c2e', 0.08),
        blendHex(palette.color, '#111c2e', 0.12),
        blendHex(palette.color, '#111c2e', 0.18),
        blendHex(palette.color, '#111c2e', 0.26),
        blendHex(palette.color, '#111c2e', 0.4),
        blendHex(palette.color, '#111c2e', 0.56),
        palette.color,
        blendHex('#000000', palette.color, 0.12),
        blendHex('#000000', palette.color, 0.24),
        blendHex('#000000', palette.color, 0.38),
      ]
    : [
        blendHex(palette.color, '#ffffff', 0.035),
        blendHex(palette.color, '#ffffff', 0.07),
        blendHex(palette.color, '#ffffff', 0.14),
        blendHex(palette.color, '#ffffff', 0.25),
        blendHex(palette.color, '#ffffff', 0.42),
        blendHex(palette.color, '#ffffff', 0.65),
        palette.color,
        blendHex('#000000', palette.color, 0.12),
        blendHex('#000000', palette.color, 0.24),
        blendHex('#000000', palette.color, 0.38),
      ];

  root.dataset.theme = mode.value;
  root.classList.toggle('t-theme-dark', isDark);
  root.style.colorScheme = mode.value;
  root.style.setProperty('--td-brand-color', palette.color);
  root.style.setProperty('--td-brand-color-hover', hover);
  root.style.setProperty('--td-brand-color-active', active);
  root.style.setProperty('--td-brand-color-light', brandSoft);
  root.style.setProperty('--td-brand-color-focus', paletteShades[1]);
  root.style.setProperty('--td-brand-color-disabled', paletteShades[3]);
  root.style.setProperty('--td-brand-color-light-hover', paletteShades[2]);
  root.style.setProperty('--td-text-color-brand', palette.color);
  root.style.setProperty('--td-text-color-link', brandStrong);
  root.style.setProperty(
    '--crm-brand-gradient',
    `linear-gradient(90deg, ${palette.color}, ${hover})`,
  );
  root.style.setProperty('--crm-brand-soft', brandSoft);
  root.style.setProperty('--crm-brand-soft-hover', brandSoftHover);
  root.style.setProperty('--crm-brand-border', brandBorder);
  root.style.setProperty('--crm-brand-strong', brandStrong);
  root.style.setProperty('--crm-brand-on-dark', brandOnDark);
  root.style.setProperty('--crm-brand-action', brandAction);
  root.style.setProperty('--crm-brand-action-hover', brandActionHover);
  root.style.setProperty('--crm-brand-action-active', brandActionActive);
  root.style.setProperty('--td-bg-color-container-hover', brandSoftHover);
  root.style.setProperty('--td-bg-color-container-active', brandSoft);
  root.style.setProperty('--td-bg-color-secondarycontainer-hover', brandSoftHover);

  paletteShades.forEach((shade, index) => {
    root.style.setProperty(`--td-brand-color-${index + 1}`, shade);
  });

  const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeColor) themeColor.content = isDark ? '#0b1220' : palette.color;
}

export function initializeAppearance(): void {
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
      if (stored) {
        const parsed: unknown = JSON.parse(stored);
        if (parsed && typeof parsed === 'object') {
          const value = parsed as { mode?: unknown; paletteId?: unknown };
          if (value.mode === 'light' || value.mode === 'dark') mode.value = value.mode;
          if (
            typeof value.paletteId === 'string' &&
            appearancePalettes.some((palette) => palette.id === value.paletteId)
          ) {
            paletteId.value = value.paletteId;
          }
        }
      }
    } catch {
      // Ignore malformed or unavailable persisted preferences and use the defaults.
    }
  }

  applyAppearance();
}

export function setAppearanceMode(value: AppearanceMode): void {
  mode.value = value;
  applyAppearance();
  persistAppearance();
}

export function setAppearancePalette(value: string): void {
  if (!appearancePalettes.some((palette) => palette.id === value)) return;
  paletteId.value = value;
  applyAppearance();
  persistAppearance();
}

export function useAppearance() {
  return {
    mode: readonly(mode),
    paletteId: readonly(paletteId),
    palettes: appearancePalettes,
    setMode: setAppearanceMode,
    setPalette: setAppearancePalette,
  };
}
