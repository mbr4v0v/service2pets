import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { transaccion } from '../bd.ts';
import { ErrorApi, noEncontrado } from '../errores.ts';
import { buscarPersonas, datosDePersona, eliminarPersona, impedimentos, personaPorId } from '../personas.ts';
import { crearRecuperacion } from '../recuperacion.ts';
import { vencerSolicitudes } from '../solicitudes.ts';
import { Validador, esId, normalizarCorreo } from '../validar.ts';

/** A6: entregar o eliminar los datos de una persona. Se registra dentro del plugin que ya exige administrador. */
export function rutasAdminPersonas(app: FastifyInstance, pool: pg.Pool): void {
  // Con POST, el nombre o correo que se busca no queda en la URL ni en los registros.
  app.post('/api/admin/personas/buscar', async (req) => {
    const v = new Validador(req.body);
    const texto = v.texto('texto', 2, 254);
    v.terminar();
    return { personas: await buscarPersonas(pool, texto) };
  });

  app.get<{ Params: { id: string } }>('/api/admin/personas/:id', async (req) => {
    if (!esId(req.params.id)) throw noEncontrado();
    await vencerSolicitudes(pool);
    const persona = await personaPorId(pool, req.params.id);
    return { persona, impedimentos: await impedimentos(pool, persona) };
  });

  app.get<{ Params: { id: string } }>('/api/admin/personas/:id/datos', async (req) => {
    if (!esId(req.params.id)) throw noEncontrado();
    return transaccion(pool, async (c) => {
      await c.query('set transaction isolation level repeatable read, read only');
      return datosDePersona(c, await personaPorId(c, req.params.id));
    });
  });

  // Contraseña olvidada. La cuenta de administrador se recupera desde la máquina, no desde aquí.
  app.post<{ Params: { id: string } }>('/api/admin/personas/:id/recuperacion', async (req, res) => {
    if (!esId(req.params.id)) throw noEncontrado();
    const recuperacion = await transaccion(pool, async (c) => {
      await c.query('select 1 from usuarios where id = $1 for update', [req.params.id]);
      const persona = await personaPorId(c, req.params.id);
      if (persona.esAdmin) throw new ErrorApi(409, 'es_administrador', 'La contraseña de un administrador no se recupera desde aquí.');
      return crearRecuperacion(c, persona.id);
    });
    return res.code(201).send(recuperacion);
  });

  app.post<{ Params: { id: string } }>('/api/admin/personas/:id/eliminar', async (req, res) => {
    const { id } = req.params;
    if (!esId(id)) throw noEncontrado();
    await personaPorId(pool, id);
    const v = new Validador(req.body);
    const correo = normalizarCorreo(v.texto('correo', 1, 254));
    v.terminar();
    await vencerSolicitudes(pool);
    await transaccion(pool, (c) => eliminarPersona(c, id, correo));
    return res.code(204).send();
  });
}
