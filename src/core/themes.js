/**
 * VzlaDolar — Gestión de los 2 temas visuales oficiales:
 *  1) gris-negro  : (Predeterminado) Fondo gris neutro con botones negro carbón suave
 *  2) negro-verde : (Secundario) Fondo negro AMOLED con botones verdes
 */

const THEME_STORAGE_KEY = 'vzladolar_theme_v1';

export const THEMES = Object.freeze([
  {
    id: 'gris-negro',
    name: 'Gris / Negro',
    description: 'Fondo gris neutro con botones negro carbón suave',
    bgPreview: '#cfd5df',
    btnPreview: '#2d3139',
    metaColor: '#cfd5df'
  },
  {
    id: 'negro-verde',
    name: 'Negro / Verde',
    description: 'Fondo negro AMOLED con botones verdes',
    bgPreview: '#07090b',
    btnPreview: '#16a34a',
    metaColor: '#07090b'
  }
]);

export const DEFAULT_THEME_ID = 'gris-negro';

export function isValidTheme(themeId) {
  return THEMES.some((t) => t.id === themeId);
}

export function loadSavedTheme(storage = globalThis.localStorage) {
  try {
    const saved = storage?.getItem(THEME_STORAGE_KEY);
    if (saved === 'gris-azul') return 'gris-negro';
    if (saved && isValidTheme(saved)) return saved;
  } catch {
    // Fallback al tema por defecto
  }
  return DEFAULT_THEME_ID;
}

export function applyTheme(themeId, { doc = globalThis.document, storage = globalThis.localStorage } = {}) {
  const normalized = themeId === 'gris-azul' ? 'gris-negro' : themeId;
  const safeId = isValidTheme(normalized) ? normalized : DEFAULT_THEME_ID;
  const meta = THEMES.find((t) => t.id === safeId);

  if (doc?.documentElement) {
    doc.documentElement.setAttribute('data-theme', safeId);
  }
  if (doc) {
    const metaTheme = doc.querySelector('meta[name="theme-color"]');
    if (metaTheme && meta) {
      metaTheme.setAttribute('content', meta.metaColor);
    }
  }
  try {
    storage?.setItem(THEME_STORAGE_KEY, safeId);
  } catch {
    // Ignorar error de almacenamiento
  }
  return safeId;
}
