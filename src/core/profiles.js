/**
 * VzlaDolar — Gestor de Perfiles de Pago Móvil (Venezuela)
 * Guarda datos locales de Pago Móvil para editar, marcar predeterminado, copiar
 * y compartir con el monto calculado en 1 toque.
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

function resolveBank(bankCode, bankName) {
  return (
    VE_BANKS.find((b) => b.code === bankCode) || {
      code: bankCode || '0102',
      name: bankName || 'Banco de Venezuela'
    }
  );
}

function ensureSingleDefault(list) {
  if (!Array.isArray(list) || list.length === 0) return [];
  const defaultIdx = list.findIndex((p) => Boolean(p?.isDefault));
  const chosenIdx = defaultIdx >= 0 ? defaultIdx : 0;
  return list.map((p, idx) => ({
    ...p,
    isDefault: idx === chosenIdx
  }));
}

export function loadProfiles(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(PROFILES_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? ensureSingleDefault(list) : [];
  } catch {
    return [];
  }
}

export function saveProfiles(profiles, storage = globalThis.localStorage) {
  try {
    storage?.setItem(PROFILES_KEY, JSON.stringify(ensureSingleDefault(profiles)));
  } catch {
    // Ignorar límites de almacenamiento
  }
}

export function getDefaultProfile(profiles = []) {
  if (!Array.isArray(profiles) || profiles.length === 0) return null;
  return profiles.find((p) => Boolean(p?.isDefault)) || profiles[0] || null;
}

export function addProfile(data, storage = globalThis.localStorage) {
  const bank = resolveBank(data.bankCode, data.bankName);
  const current = loadProfiles(storage);

  const profile = {
    id: `pm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    alias: String(data.alias || bank.name).trim(),
    bankCode: bank.code,
    bankName: bank.name,
    phone: String(data.phone || '').trim(),
    docId: String(data.docId || '').trim().toUpperCase(),
    holder: String(data.holder || '').trim(),
    isDefault: current.length === 0
  };

  const list = ensureSingleDefault([profile, ...current]);
  saveProfiles(list, storage);
  const savedProfile = list.find((p) => p.id === profile.id) || profile;
  return { profile: savedProfile, profiles: list };
}

export function updateProfile(id, data, storage = globalThis.localStorage) {
  const current = loadProfiles(storage);
  const idx = current.findIndex((p) => p.id === id);
  if (idx < 0) {
    return { profile: null, profiles: current };
  }

  const prev = current[idx];
  const bank = resolveBank(data.bankCode ?? prev.bankCode, data.bankName ?? prev.bankName);
  const updated = {
    ...prev,
    alias: String(data.alias || bank.name).trim(),
    bankCode: bank.code,
    bankName: bank.name,
    phone: String(data.phone || '').trim(),
    docId: String(data.docId || '').trim().toUpperCase(),
    holder: String(data.holder || '').trim()
  };

  const next = current.map((p, i) => (i === idx ? updated : p));
  const normalized = ensureSingleDefault(next);
  saveProfiles(normalized, storage);
  return { profile: normalized[idx], profiles: normalized };
}

export function setDefaultProfile(id, storage = globalThis.localStorage) {
  const current = loadProfiles(storage);
  if (!current.some((p) => p.id === id)) return current;
  const next = current.map((p) => ({
    ...p,
    isDefault: p.id === id
  }));
  saveProfiles(next, storage);
  return next;
}

export function deleteProfile(id, storage = globalThis.localStorage) {
  const list = ensureSingleDefault(loadProfiles(storage).filter((p) => p.id !== id));
  saveProfiles(list, storage);
  return list;
}

export const DOC_PREFIXES = Object.freeze(['V', 'E', 'J', 'G', 'P']);

/**
 * Separa un documento guardado (ej. "V-12.345.678" o "J-12345678-9") en
 * prefijo de lista bancaria ('V' | 'E' | 'J' | 'G' | 'P') y solo dígitos.
 */
export function splitDocId(rawDocId) {
  const cleaned = String(rawDocId || '').trim().toUpperCase();
  const match = cleaned.match(/^([VEJGP])[- ]?(.*)$/);
  if (match) {
    return {
      prefix: match[1],
      number: match[2].replace(/\D/g, '')
    };
  }
  return {
    prefix: 'V',
    number: cleaned.replace(/\D/g, '')
  };
}

/**
 * Combina el prefijo elegido en la lista ('V', 'E', 'J', 'G', 'P') con solo números.
 */
export function buildDocId(prefix, rawNumber) {
  const safePrefix = DOC_PREFIXES.includes(String(prefix || '').toUpperCase())
    ? String(prefix).toUpperCase()
    : 'V';
  const digits = String(rawNumber || '').replace(/\D/g, '');
  if (!digits) return '';
  if ((safePrefix === 'J' || safePrefix === 'G' || safePrefix === 'P') && digits.length === 9) {
    return `${safePrefix}-${digits.slice(0, 8)}-${digits.slice(8)}`;
  }
  return `${safePrefix}-${digits}`;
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

  // RIF (J, G, P) ingresado como 9 dígitos seguidos sin guion -> J-12345678-9
  const rifCompactMatch = cleaned.match(/^([JGP])[-]?(\d{8})(\d)$/);
  if (rifCompactMatch) {
    const [, letter, body, check] = rifCompactMatch;
    return `${letter}-${body}-${check}`;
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

/**
 * Construye las opciones inteligentes para compartir Pago Móvil por WhatsApp:
 * - Si el monto actual en Bs es <= 0, recomienda enviar directamente solo datos (nunca "Bs 0,00").
 * - Si hay monto positivo, entrega ambas variantes listas (sin monto y con monto).
 */
export function buildPagoMovilShareOptions(profile, amountVes = 0, formatBsFn = null) {
  const num = Number(amountVes);
  const hasAmount = Number.isFinite(num) && num > 0.005;
  const formattedBs = hasAmount
    ? typeof formatBsFn === 'function'
      ? formatBsFn(num)
      : num.toFixed(2).replace('.', ',')
    : null;
  return {
    hasAmount,
    formattedBs,
    textOnly: formatPagoMovilText(profile),
    textWithAmount: hasAmount ? formatPagoMovilText(profile, formattedBs) : formatPagoMovilText(profile)
  };
}
