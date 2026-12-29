export interface Punto { lat: number; lng: number }

/** Tamaño de la celda fija de la posición aproximada (M7), unos 200 m. */
const PASO_LAT = 0.0018;
const PASO_LNG = 0.0021;
const RADIO_TIERRA_KM = 6371;
const METROS_POR_GRADO = 111194.93;

const rad = (grados: number) => (grados * Math.PI) / 180;

/** Distancia en línea recta (Haversine). No consulta a Google (G1). */
export function distanciaKm(a: Punto, b: Punto): number {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * RADIO_TIERRA_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Un decimal, con mínimo 0,1. */
export const redondearKm = (km: number) => Math.max(0.1, Math.round(km * 10) / 10);

const centroDeCelda = (valor: number, paso: number) => Number(((Math.floor(valor / paso) + 0.5) * paso).toFixed(6));

/** Centro de la celda que contiene el punto. Es determinista: repetir la consulta no permite promediar el punto real. */
export const aproximar = (p: Punto): Punto => ({ lat: centroDeCelda(p.lat, PASO_LAT), lng: centroDeCelda(p.lng, PASO_LNG) });

/** Mueve un punto la cantidad de metros indicada hacia el norte y hacia el este. */
export const desplazar = (p: Punto, norteM: number, esteM: number): Punto => ({
  lat: p.lat + norteM / METROS_POR_GRADO,
  lng: p.lng + esteM / (METROS_POR_GRADO * Math.cos(rad(p.lat))),
});

/** Minutos a pie (R13): línea recta con un 30 % de desvío, a 4,5 km/h. Aproximado y sin consultar a Google. */
export const minutosAPie = (km: number): number => Math.max(1, Math.ceil(((km * 1.3) / 4.5) * 60));
