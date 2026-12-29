import { desplazar, type Punto } from './geo.ts';

export interface ResultadoGeo { texto: string; lat: number; lng: number; placeId: string }

/** Cualquier falla (red, clave rechazada, límite de Google) se informa con una excepción sin detalles. */
export interface Geocodificador {
  buscar(texto: string, centro: Punto, radioKm: number): Promise<ResultadoGeo[]>;
}

const redondear = (n: number) => Number(n.toFixed(6));

type Objeto = Record<string, unknown>;
const esObjeto = (v: unknown): v is Objeto => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Recuadro amplio de Chile continental, solo para cuando addressComponents no dice el país con certeza. */
const CHILE = { latMin: -56.5, latMax: -17.0, lngMin: -76.5, lngMax: -66.0 };

/** true: Chile; false: otro país; null: no se puede saber por los componentes. */
function paisChileno(componentes: unknown): boolean | null {
  if (!Array.isArray(componentes)) return null;
  for (const c of componentes) {
    if (!esObjeto(c) || !Array.isArray(c.types) || !c.types.includes('country')) continue;
    const codigo = typeof c.shortText === 'string' ? c.shortText : typeof c.short_name === 'string' ? c.short_name : null;
    return codigo === null ? null : codigo.toUpperCase() === 'CL';
  }
  return null;
}

/** Geocodificación de Google, versión 4. La clave solo viaja en la cabecera y nunca sale de esta función. */
export function geocodificadorGoogle(clave: string): Geocodificador {
  return {
    async buscar(texto, centro, radioKm) {
      const sudoeste = desplazar(centro, -radioKm * 1000, -radioKm * 1000);
      const noreste = desplazar(centro, radioKm * 1000, radioKm * 1000);
      const url = new URL(`https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(texto)}`);
      url.search = new URLSearchParams({
        languageCode: 'es',
        regionCode: 'CL',
        'locationBias.rectangle.low.latitude': String(sudoeste.lat),
        'locationBias.rectangle.low.longitude': String(sudoeste.lng),
        'locationBias.rectangle.high.latitude': String(noreste.lat),
        'locationBias.rectangle.high.longitude': String(noreste.lng),
      }).toString();
      // Sin el texto ni la clave en los mensajes: cualquier falla se informa de forma genérica.
      let cuerpo: unknown;
      try {
        const res = await fetch(url, {
          headers: {
            'X-Goog-Api-Key': clave,
            'X-Goog-FieldMask': 'results.placeId,results.formattedAddress,results.location,results.addressComponents',
          },
          signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) throw new Error();
        cuerpo = await res.json();
      } catch {
        throw new Error('Google no pudo responder');
      }
      if (!esObjeto(cuerpo)) throw new Error('Google no pudo responder');
      if (cuerpo.results === undefined || cuerpo.results === null) return [];
      if (!Array.isArray(cuerpo.results)) throw new Error('Google no pudo responder');
      const resultados: ResultadoGeo[] = [];
      for (const r of cuerpo.results) {
        if (!esObjeto(r) || !esObjeto(r.location)) continue;
        const { latitude: lat, longitude: lng } = r.location;
        if (typeof r.formattedAddress !== 'string' || typeof r.placeId !== 'string' || typeof lat !== 'number' || typeof lng !== 'number') continue;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const pais = paisChileno(r.addressComponents);
        const enChile = pais ?? (lat >= CHILE.latMin && lat <= CHILE.latMax && lng >= CHILE.lngMin && lng <= CHILE.lngMax);
        if (!enChile) continue;
        resultados.push({ texto: r.formattedAddress.slice(0, 200), lat: redondear(lat), lng: redondear(lng), placeId: r.placeId });
        if (resultados.length === 5) break;
      }
      return resultados;
    },
  };
}
