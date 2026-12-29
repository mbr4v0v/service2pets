import type { Punto } from '../tipos.ts';

/** Posición en píxeles del mundo a zoom 0 (Mercator, mosaicos de 256). */
export function aMundo(p: Punto): { x: number; y: number } {
  const seno = Math.min(0.9999, Math.max(-0.9999, Math.sin((p.lat * Math.PI) / 180)));
  return { x: ((p.lng + 180) / 360) * 256, y: (0.5 - Math.log((1 + seno) / (1 - seno)) / (4 * Math.PI)) * 256 };
}

export function deMundo(x: number, y: number): Punto {
  const n = Math.PI - 2 * Math.PI * (y / 256);
  return { lat: (180 / Math.PI) * Math.atan(Math.sinh(n)), lng: (x / 256) * 360 - 180 };
}

export const ZOOM_MIN = 12;
export const ZOOM_MAX = 14;
const MARGEN_PX = 56;

/** Centro y zoom que dejan a la vista todos los puntos, sin pasar de un zoom razonable (ni calle suelta ni ciudad entera). */
export function vistaPara(puntos: Punto[], ancho: number, alto: number): { centro: Punto; zoom: number } {
  const m = puntos.map(aMundo);
  const x0 = Math.min(...m.map((p) => p.x)), x1 = Math.max(...m.map((p) => p.x));
  const y0 = Math.min(...m.map((p) => p.y)), y1 = Math.max(...m.map((p) => p.y));
  const util = (v: number) => Math.max(40, v - 2 * MARGEN_PX);
  const ocupa = Math.max((x1 - x0) / util(ancho), (y1 - y0) / util(alto), 1e-9);
  const zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.floor(Math.log2(1 / ocupa))));
  return { centro: deMundo((x0 + x1) / 2, (y0 + y1) / 2), zoom };
}

/**
 * Si dos o más marcadores quedan a menos de `minimo` px, los reparte en círculo alrededor de su centro para que todos
 * se puedan tocar. Devuelve el desplazamiento en píxeles de cada uno (solo los que se mueven).
 */
export function separar(items: { id: string; x: number; y: number }[], minimo = 44): Map<string, { dx: number; dy: number }> {
  const resultado = new Map<string, { dx: number; dy: number }>();
  const grupos: typeof items[] = [];
  for (const it of items) {
    const g = grupos.find((grupo) => Math.hypot(grupo[0]!.x - it.x, grupo[0]!.y - it.y) < minimo);
    if (g) g.push(it); else grupos.push([it]);
  }
  for (const g of grupos) {
    if (g.length < 2) continue;
    const ordenado = [...g].sort((a, b) => (a.id < b.id ? -1 : 1));
    const radio = Math.max(26, (minimo * 0.55) / Math.sin(Math.PI / ordenado.length));
    ordenado.forEach((it, i) => {
      const ang = (2 * Math.PI * i) / ordenado.length - Math.PI / 2;
      resultado.set(it.id, { dx: Math.cos(ang) * radio, dy: Math.sin(ang) * radio });
    });
  }
  return resultado;
}

/** Centro y zoom que dejan el círculo de la zona entero a la vista, sin límite mínimo de zoom. */
export function vistaZona(centro: Punto, radioKm: number, ancho: number, alto: number): { centro: Punto; zoom: number } {
  const metrosPorPx = (40075016.686 * Math.cos((centro.lat * Math.PI) / 180)) / 256;
  const diametro = (2 * radioKm * 1000) / metrosPorPx;
  const util = Math.max(40, Math.min(ancho, alto) - 24);
  return { centro, zoom: Math.max(0, Math.min(ZOOM_MAX, Math.floor(Math.log2(util / diametro)))) };
}
