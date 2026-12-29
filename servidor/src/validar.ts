import { validacion } from './errores.ts';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const esId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

// Caracteres de control, salvo tabulación y saltos de línea. PostgreSQL no admite el nulo.
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export const normalizarCorreo = (correo: string) => correo.trim().toLowerCase();

/** Devuelve el celular como +569XXXXXXXX, o null si no es válido. */
export function normalizarCelular(texto: string): string | null {
  const m = /^(?:\+?56)?(9\d{8})$/.exec(texto.replace(/\s+/g, ''));
  return m ? `+56${m[1]}` : null;
}

/**
 * Lee los campos de un objeto y junta los errores. Cuando un campo falla, devuelve un valor
 * de relleno: hay que llamar a `terminar()` antes de usar los datos.
 */
export class Validador {
  readonly campos: Record<string, string>;
  private readonly datos: Record<string, unknown>;
  private readonly prefijo: string;

  constructor(datos: unknown, prefijo = '', campos: Record<string, string> = {}) {
    if (typeof datos !== 'object' || datos === null || Array.isArray(datos)) {
      if (!prefijo) throw validacion({}, 'No pudimos leer los datos enviados.');
      campos[prefijo] = 'Completa este dato.';
      datos = {};
    }
    this.datos = datos as Record<string, unknown>;
    this.prefijo = prefijo;
    this.campos = campos;
  }

  error(campo: string, mensaje: string): void {
    this.campos[this.prefijo ? `${this.prefijo}.${campo}` : campo] ??= mensaje;
  }

  valor(campo: string): unknown {
    return Object.hasOwn(this.datos, campo) ? this.datos[campo] : undefined;
  }

  /** Validador para un objeto interior, que comparte los errores. */
  dentro(campo: string): Validador {
    return new Validador(this.valor(campo), this.prefijo ? `${this.prefijo}.${campo}` : campo, this.campos);
  }

  terminar(): void {
    if (Object.keys(this.campos).length) throw validacion(this.campos);
  }

  texto(campo: string, min: number, max: number): string {
    const v = this.valor(campo);
    if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
      this.error(campo, 'Completa este dato.');
      return '';
    }
    if (typeof v !== 'string' || CONTROL.test(v)) {
      this.error(campo, 'Escribe un texto válido.');
      return '';
    }
    const limpio = v.trim();
    const largo = [...limpio].length;
    if (largo < min) this.error(campo, `Escribe al menos ${min} caracteres.`);
    if (largo > max) this.error(campo, `Escribe como máximo ${max} caracteres.`);
    return limpio;
  }

  vacio(campo: string): boolean {
    const v = this.valor(campo);
    return v === undefined || v === null || (typeof v === 'string' && !v.trim());
  }

  textoOpcional(campo: string, max: number): string | null {
    return this.vacio(campo) ? null : this.texto(campo, 1, max);
  }

  booleano(campo: string): boolean {
    const v = this.valor(campo);
    if (typeof v !== 'boolean') this.error(campo, 'Elige una opción.');
    return v === true;
  }

  numero(campo: string, min: number, max: number, entero = false): number {
    const v = this.valor(campo);
    if (v === undefined || v === null || v === '') {
      this.error(campo, 'Completa este dato.');
    } else if (typeof v !== 'number' || !Number.isFinite(v)) {
      this.error(campo, 'Escribe un número.');
    } else if (entero && !Number.isInteger(v)) {
      this.error(campo, 'Escribe un número entero, sin decimales.');
    } else if (v < min || v > max) {
      this.error(campo, `Debe estar entre ${numeroChileno(min)} y ${numeroChileno(max)}.`);
    } else {
      return v;
    }
    return 0;
  }

  opcion<T extends string>(campo: string, opciones: readonly T[]): T {
    const v = this.valor(campo);
    if (typeof v === 'string' && (opciones as readonly string[]).includes(v)) return v as T;
    this.error(campo, 'Elige una opción de la lista.');
    return opciones[0] as T;
  }

  lista(campo: string): unknown[] {
    const v = this.valor(campo);
    return Array.isArray(v) ? v : [];
  }

  /** Fecha "YYYY-MM-DD" que existe en el calendario. */
  fecha(campo: string): string {
    const v = this.valor(campo);
    if (v === undefined || v === null || v === '') {
      this.error(campo, 'Completa este dato.');
      return '';
    }
    const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) : null;
    if (m) {
      const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
      const f = new Date(Date.UTC(anio, mes - 1, dia));
      if (anio >= 2000 && f.getUTCFullYear() === anio && f.getUTCMonth() === mes - 1 && f.getUTCDate() === dia) return v as string;
    }
    this.error(campo, 'Escribe una fecha válida, como 2026-12-31.');
    return '';
  }

  /** Hora "HH:MM" de 00:00 a 23:59, con minutos múltiplos de `paso`. */
  hora(campo: string, paso = 1): string {
    const v = this.valor(campo);
    if (v === undefined || v === null || v === '') {
      this.error(campo, 'Completa este dato.');
      return '';
    }
    const m = typeof v === 'string' ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(v) : null;
    if (!m) {
      this.error(campo, 'Escribe una hora válida, como 14:30.');
      return '';
    }
    if (Number(m[2]) % paso !== 0) {
      this.error(campo, `Usa minutos en múltiplos de ${paso}.`);
      return '';
    }
    return v as string;
  }

  celular(campo: string): string {
    const v = this.texto(campo, 1, 40);
    const normalizado = normalizarCelular(v);
    if (!normalizado) this.error(campo, 'Escribe un celular chileno, por ejemplo 9 1234 5678.');
    return normalizado ?? '';
  }
}

export const numeroChileno = (n: number) => new Intl.NumberFormat('es-CL', { useGrouping: 'always' }).format(n);
