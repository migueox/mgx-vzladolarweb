/**
 * TasaVE — Gestor de Perfiles de Pago Móvil (Venezuela)
 * Guarda datos locales de Pago Móvil para copiar y compartir con el monto calculado en 1 toque.
 */

const PROFILES_KEY = 'vzladolar_pagomovil_profiles_v1';

export const VE_BANKS = Object.freeze([
  { code: '0102', name: 'Banco de Venezuela' },
  { code: '0105', name: 'Banco Mercantil' },
  { code: '0108', name: 'BBVA Provincial' },
  { code: '0134', name: 'Banesco' },
  { code: '0172', name: 'Bancamiga' },
  { code: '0191', name: 'Banco Nacional de Crédito (BNC)' },
  { code: '0114', name: 'Bancaribe' },
  { code: '0115', name: 'Banco Exterior' },
  { code: '0128', name: 'Banco Caroní' },
  { code: '0137', name: 'Sofitasa' },
  { code: '0138', name: 'Banco Plaza' },
  { code: '0151', name: 'BFC Banco Fondo Común' },
  { code: '0156', name: '100% Banco' },
  { code: '0157', name: 'DelSur' },
  { code: '0163', name: 'Banco del Tesoro' },
  { code: '0168', name: 'Bancrecer' },
  { code: '0169', name: 'R4 Banco Microfinanciero' },
  { code: '0171', name: 'Banco Activo' },
  { code: '0174', name: 'Banplus' },
  { code: '0175', name: 'Banco Digital de los Trabajadores (BDT)' },
  { code: '0177', name: 'Banfanb' }
]);

export function loadProfiles(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(PROFILES_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveProfiles(profiles, storage = globalThis.localStorage) {
  try {
    storage?.setItem(PROFILES_KEY, JSON.stringify(profiles));
  } catch {
    // Ignorar límites de almacenamiento
  }
}

export function addProfile(data, storage = globalThis.localStorage) {
  const bank = VE_BANKS.find((b) => b.code === data.bankCode) || {
    code: data.bankCode || '0102',
    name: data.bankName || 'Banco de Venezuela'
  };

  const profile = {
    id: `pm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    alias: String(data.alias || bank.name).trim(),
    bankCode: bank.code,
    bankName: bank.name,
    phone: String(data.phone || '').trim(),
    docId: String(data.docId || '').trim().toUpperCase(),
    holder: String(data.holder || '').trim()
  };

  const list = loadProfiles(storage);
  list.unshift(profile);
  saveProfiles(list, storage);
  return { profile, profiles: list };
}

export function deleteProfile(id, storage = globalThis.localStorage) {
  const list = loadProfiles(storage).filter((p) => p.id !== id);
  saveProfiles(list, storage);
  return list;
}

/**
 * Formatea Cédula o RIF de forma limpia (ej. "v-12345678" -> "V-12.345.678", "j-12345678-9" -> "J-12345678-9").
 */
export function formatDocId(rawDocId) {
  const cleaned = String(rawDocId || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) return '';

  // Cédula venezolana (V o E) sin dígito verificador final -> V-00.000.000
  const cedulaMatch = cleaned.match(/^([VE])[-]?([0-9.]+)$/);
  if (cedulaMatch) {
    const letter = cedulaMatch[1];
    const digits = cedulaMatch[2].replace(/\./g, '');
    if (/^\d+$/.test(digits)) {
      const formatted = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
      return `${letter}-${formatted}`;
    }
  }

  // RIF (J, G, V, E, P) con guion o sin guion
  const rifMatch = cleaned.match(/^([VEJGP])[-]?(\d+)(?:-(\d))?$/);
  if (rifMatch) {
    const [, letter, body, check] = rifMatch;
    return check ? `${letter}-${body}-${check}` : `${letter}-${body}`;
  }

  return cleaned;
}

export function formatPagoMovilText(profile, amountBsFormatted = null) {
  const lines = [
    `${profile.bankCode} - ${profile.bankName}`,
    `${profile.phone}`,
    `${formatDocId(profile.docId)}`
  ];
  if (amountBsFormatted) lines.push(`Bs ${amountBsFormatted}`);
  return lines.join('\n');
}
