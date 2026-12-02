/** Compara nombres de catálogo sin depender de mayúsculas, acentos ni espacios sobrantes. */
export const claveTexto = (t?: string | null) =>
    (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

export const mismoTexto = (a?: string | null, b?: string | null) => claveTexto(a) === claveTexto(b);
