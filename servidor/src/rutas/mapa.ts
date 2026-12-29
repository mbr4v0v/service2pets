import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { leerAjustes } from '../ajustes.ts';
import type { Opciones } from '../configuracion.ts';
import { centroDe } from '../disponibilidad.ts';

/** G2 y G7: con clave en .env, modo google; sin ella, un mapa simulado propio y ninguna llamada a Google. */
export function rutasMapa(app: FastifyInstance, pool: pg.Pool, google: Opciones['google'], buscaDirecciones: boolean): void {
  app.get('/api/mapa/configuracion', async () => {
    const ajustes = await leerAjustes(pool);
    return {
      modo: google ? 'google' : 'simulado',
      clave: google?.clave ?? null,
      mapId: google?.mapId ?? null,
      buscaDirecciones,
      centro: centroDe(ajustes),
      radioKm: ajustes.radioKm,
    };
  });
}
