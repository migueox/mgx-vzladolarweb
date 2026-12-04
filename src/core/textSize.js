/**
 * VzlaDolar — Accesibilidad: ajuste del tamaño de texto para usuarios con baja visión.
 * Escala toda la interfaz de forma proporcional mediante `data-text-size` en <html>.
 */

const TEXT_SIZE_STORAGE_KEY = 'vzladolar_text_size_v1';

export const TEXT_SIZES = Object.freeze([
  { id: 'normal', label: 'Normal', percent: '100%', scale: 1 },
  { id: 'large', label: 'Grande', percent: '115%', scale: 1.15 },
  { id: 'xlarge', label: 'Muy grande', percent: '130%', scale: 1.3 },
  { id: 'xxlarge', label: 'Extra grande', percent: '145%', scale: 1.45 }
]);

export const DEFAULT_TEXT_SIZE_ID = 'normal';

export function isValidTextSize(sizeId) {
  return TEXT_SIZES.some((s) => s.id === sizeId);
}

export function getTextSizeMeta(sizeId) {
  return TEXT_SIZES.find((s) => s.id === sizeId) || TEXT_SIZES[0];
}

export function loadSavedTextSize(storage = globalThis.localStorage) {
  try {
    const saved = storage?.getItem(TEXT_SIZE_STORAGE_KEY);
    if (saved && isValidTextSize(saved)) return saved;
  } catch {
    // Fallback al tamaño normal
  }
  return DEFAULT_TEXT_SIZE_ID;
}

export function applyTextSize(sizeId, { doc = globalThis.document, storage = globalThis.localStorage } = {}) {
  const safeId = isValidTextSize(sizeId) ? sizeId : DEFAULT_TEXT_SIZE_ID;

  if (doc?.documentElement) {
    doc.documentElement.setAttribute('data-text-size', safeId);
  }
  try {
    storage?.setItem(TEXT_SIZE_STORAGE_KEY, safeId);
  } catch {
    // Ignorar límites de almacenamiento
  }
  return safeId;
}
