import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { transaccion } from '../bd.ts';
import { anotarIntento, anotarRegistro, limpiarIntentos } from '../limiteIntentos.ts';
import { cifrar, verificar } from '../contrasenas.ts';
import { ErrorApi } from '../errores.ts';
import { anularRecuperacion, usarRecuperacion } from '../recuperacion.ts';
import { abrirSesion, cerrarOtrasSesiones, cerrarSesion, entregarSesion, leerUsuario } from '../sesiones.ts';
import { Validador, normalizarCorreo } from '../validar.ts';

/** Debe coincidir con la fecha que muestra `web/src/paginas/Terminos.tsx`: al cambiar el texto, cambiar las dos. */
export const VERSION_TERMINOS = '2026-12-29-provisoria';
const CORREO = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** El mínimo de 4 es solo para la versión de prueba; en el registro es 10. */
function leerNueva(v: Validador): string {
  const nueva = v.valor('nueva');
  const largo = typeof nueva === 'string' ? [...nueva].length : 0;
  if (largo < 4 || largo > 128) v.error('nueva', 'Usa entre 4 y 128 caracteres.');
  return typeof nueva === 'string' ? nueva : '';
}

export function rutasPublicas(app: FastifyInstance, pool: pg.Pool): void {
  app.post('/api/registro', async (req, res) => {
    const v = new Validador(req.body);
    const nombre = v.texto('nombre', 2, 80);
    const correo = normalizarCorreo(v.texto('correo', 1, 254));
    if (!CORREO.test(correo)) v.error('correo', 'Escribe un correo válido, por ejemplo nombre@correo.cl.');
    const telefono = v.celular('telefono');
    const contrasena = v.valor('contrasena');
    const largo = typeof contrasena === 'string' ? [...contrasena].length : 0;
    if (largo < 10 || largo > 128) v.error('contrasena', 'Usa entre 10 y 128 caracteres.');
    if (v.valor('aceptaTerminos') !== true) v.error('aceptaTerminos', 'Debes aceptar los términos para crear la cuenta.');
    v.terminar();

    await anotarRegistro(pool, req.ipCliente);
    const hash = await cifrar(contrasena as string);
    const { token, usuario } = await transaccion(pool, async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `insert into usuarios (nombre, correo, telefono, contrasena_hash, terminos_version, terminos_aceptados_en)
         values ($1, $2, $3, $4, $5, now()) on conflict (correo) do nothing returning id`,
        [nombre, correo, telefono, hash, VERSION_TERMINOS]);
      if (!rows[0]) throw new ErrorApi(409, 'correo_existente', 'Ya existe una cuenta con ese correo.');
      return { token: await abrirSesion(c, rows[0].id), usuario: await leerUsuario(c, rows[0].id) };
    });
    entregarSesion(res, token);
    return res.code(201).send({ usuario });
  });

  app.post('/api/sesion', async (req, res) => {
    const v = new Validador(req.body);
    const correo = normalizarCorreo(v.texto('correo', 1, 254));
    const contrasena = v.valor('contrasena');
    if (typeof contrasena !== 'string' || !contrasena) v.error('contrasena', 'Escribe tu contraseña.');
    v.terminar();

    await anotarIntento(pool, correo, req.ipCliente);

    const { rows } = await pool.query<{ id: string; hash: string }>(
      'select id, contrasena_hash as hash from usuarios where correo = $1', [correo]);
    if (!await verificar(contrasena as string, rows[0]?.hash) || !rows[0]) {
      throw new ErrorApi(401, 'credenciales_invalidas', 'El correo o la contraseña no son correctos.');
    }
    await limpiarIntentos(pool, correo, req.ipCliente);
    entregarSesion(res, await abrirSesion(pool, rows[0].id));
    return { usuario: await leerUsuario(pool, rows[0].id) };
  });

  // Contraseña olvidada: el enlace lo crea el administrador. Va en el cuerpo, nunca en la URL ni en los registros.
  app.post('/api/recuperar', async (req, res) => {
    const v = new Validador(req.body);
    const token = v.texto('token', 1, 100);
    const nueva = leerNueva(v);
    v.terminar();
    await usarRecuperacion(pool, token, nueva);
    return res.code(204).send();
  });

  app.delete('/api/sesion', async (req, res) => {
    await cerrarSesion(pool, req, res);
    return res.code(204).send();
  });
}

export function rutasCuenta(app: FastifyInstance, pool: pg.Pool): void {
  app.put('/api/cuenta/contrasena', async (req, res) => {
    const v = new Validador(req.body);
    const actual = v.valor('actual');
    if (typeof actual !== 'string' || !actual) v.error('actual', 'Escribe tu contraseña actual.');
    const nueva = leerNueva(v);
    if (nueva && nueva === actual) v.error('nueva', 'La nueva contraseña debe ser distinta de la actual.');
    v.terminar();

    const { correo } = req.usuario;
    await anotarIntento(pool, correo, req.ipCliente);
    const { rows } = await pool.query<{ hash: string }>('select contrasena_hash as hash from usuarios where id = $1', [req.usuario.id]);
    if (!await verificar(actual as string, rows[0]?.hash) || !rows[0]) {
      throw new ErrorApi(409, 'contrasena_incorrecta', 'La contraseña actual no es correcta.');
    }
    await limpiarIntentos(pool, correo, req.ipCliente);
    const nuevoHash = await cifrar(nueva);
    await transaccion(pool, async (c) => {
      await c.query('update usuarios set contrasena_hash = $2 where id = $1', [req.usuario.id, nuevoHash]);
      // La sesión actual sigue: no se toca la disponibilidad ni la posición del proveedor.
      await cerrarOtrasSesiones(c, req);
      await anularRecuperacion(c, req.usuario.id);
    });
    return res.code(204).send();
  });
}
