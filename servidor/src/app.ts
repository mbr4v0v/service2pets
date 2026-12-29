import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import estaticos from '@fastify/static';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import type pg from 'pg';
import { leerAjustes } from './ajustes.ts';
import { anotarConexion } from './conexiones.ts';
import { crearConfianza } from './confianza.ts';
import type { Opciones } from './configuracion.ts';
import { ErrorApi, noAutenticado, noEncontrado, validacion } from './errores.ts';
import { programarLimpieza } from './limpieza.ts';
import { rutasAdmin } from './rutas/admin.ts';
import { rutasAgendables } from './rutas/agendables.ts';
import { rutasBuscar } from './rutas/buscar.ts';
import { rutasCuenta, rutasPublicas } from './rutas/cuentas.ts';
import { rutasDirecciones } from './rutas/direcciones.ts';
import { rutasDisponibilidad } from './rutas/disponibilidad.ts';
import { rutasFotos } from './rutas/fotos.ts';
import { rutasHorario } from './rutas/horario.ts';
import { rutasMapa } from './rutas/mapa.ts';
import { rutasPerros } from './rutas/perros.ts';
import { rutasGanancias } from './rutas/pagos.ts';
import { rutasProveedor } from './rutas/proveedor.ts';
import { rutasSolicitudes } from './rutas/solicitudes.ts';
import { usuarioDeSesion, type Usuario } from './sesiones.ts';
import { ZONAS } from './zonas.ts';

declare module 'fastify' {
  interface FastifyRequest {
    /** Solo existe en las rutas que exigen sesión. */
    usuario: Usuario;
    /** La petición llegó por HTTPS, a través del servicio https de Compose. */
    seguro: boolean;
    /** IP de quien se conecta, para el registro de conexiones. */
    ipCliente: string;
    /** Nonce de la política de seguridad de esta respuesta (solo en modo google). */
    nonce: string;
  }
}

const WEB = fileURLToPath(new URL('../../web/dist', import.meta.url));
// Modo simulado: la política de la etapa 1.
const CSP = "default-src 'self'; img-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/** Modo google: CSP estricta con nonce por respuesta, según la guía oficial de Maps JavaScript API. */
const cspGoogle = (nonce: string) => [
  "default-src 'self'",
  `script-src 'nonce-${nonce}' 'strict-dynamic' https: 'unsafe-eval' blob:`,
  "img-src 'self' blob: data: https://*.googleapis.com https://*.gstatic.com *.google.com *.googleusercontent.com",
  'frame-src *.google.com',
  "connect-src 'self' https://*.googleapis.com *.google.com https://*.gstatic.com data: blob:",
  'font-src https://fonts.gstatic.com',
  `style-src 'self' 'nonce-${nonce}' https://fonts.googleapis.com`,
  'worker-src blob:',
  "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');
const esApi = (url: string) => /^\/api(?:[/?]|$)/.test(url);

function origenPropio(req: FastifyRequest): boolean {
  const { origin, host } = req.headers;
  if (origin === undefined) return true;
  return URL.canParse(origin) && new URL(origin).host === host?.toLowerCase();
}

function responderError(error: unknown, req: FastifyRequest, res: FastifyReply): void {
  let e: ErrorApi;
  if (error instanceof ErrorApi) {
    e = error;
  } else {
    const { statusCode = 500, code, message, stack } = error as FastifyError;
    if (statusCode === 413) {
      e = new ErrorApi(413, 'cuerpo_muy_grande', 'Los datos enviados son demasiado grandes.');
    } else if (statusCode >= 400 && statusCode < 500) {
      e = validacion({}, 'No pudimos leer los datos enviados.');
    } else {
      // Solo estos datos: el detalle de PostgreSQL puede incluir datos personales.
      req.log.error({ codigo: code, stack }, message);
      e = new ErrorApi(500, 'error_interno', 'Tuvimos un problema. Inténtalo de nuevo en unos minutos.');
    }
  }
  res.code(e.estado).send({ error: { codigo: e.codigo, mensaje: e.message, ...(e.codigo === 'validacion' && { campos: e.campos ?? {} }), ...(e.detalle && { detalle: e.detalle }) } });
}

export async function crearApp(pool: pg.Pool, opciones: Opciones): Promise<FastifyInstance> {
  const { google } = opciones;
  const confianza = crearConfianza(opciones.servicioHttps);
  const app = Fastify({
    // Las rutas con coordenadas usan POST y cuerpo: ninguna posición llega a la URL ni a los registros.
    // En estos registros no va la dirección IP, solo el método y la ruta: la IP queda en la tabla `conexiones`.
    logger: opciones.registro && { level: 'info', serializers: { req: (r: FastifyRequest) => ({ method: r.method, url: r.url }) } },
    bodyLimit: 100 * 1024,
    frameworkErrors: (_error, req, res) => responderError(noEncontrado(), req, res),
  });
  app.decorateRequest('usuario', null as unknown as Usuario);
  app.decorateRequest('seguro', false);
  app.decorateRequest('nonce', '');
  app.decorateRequest('ipCliente', '');

  // Un cuerpo ilegible llega como undefined, para que las rutas respeten el orden de las comprobaciones.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('application/json', { parseAs: 'string' }, async (_req: FastifyRequest, texto: string | Buffer) => {
    try {
      return JSON.parse(String(texto)) as unknown;
    } catch {
      return undefined;
    }
  });
  app.addContentTypeParser('*', { parseAs: 'buffer' }, async () => undefined);

  app.setErrorHandler(responderError);

  const detenerLimpieza = programarLimpieza(pool, opciones.correo, (e) => app.log.error({ codigo: (e as { code?: string }).code }, 'La limpieza periódica falló'));
  app.addHook('onClose', async () => { detenerLimpieza(); });

  app.addHook('onRequest', async (req, res) => {
    if (google) req.nonce = randomBytes(16).toString('base64');
    req.ipCliente = await confianza.ip(req);
    req.seguro = await confianza.esHttps(req);
    res.headers({
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
      'content-security-policy': google ? cspGoogle(req.nonce) : CSP,
      'permissions-policy': 'geolocation=(self)',
    });
    if (esApi(req.url)) res.header('cache-control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !origenPropio(req)) {
      throw new ErrorApi(403, 'origen_invalido', 'La petición viene de otro sitio.');
    }
  });

  app.addHook('onResponse', async (req, res) => {
    // Solo el código del error: el detalle de PostgreSQL podría incluir la IP.
    await anotarConexion(pool, req, res.statusCode).catch((e: { code?: string }) => req.log.error({ codigo: e.code }, 'No se pudo anotar la conexión'));
  });

  app.get('/api/salud', async () => ({ estado: 'ok' }));
  rutasPublicas(app, pool);

  await app.register(async (privada) => {
    privada.addHook('onRequest', async (req) => {
      const usuario = await usuarioDeSesion(pool, req);
      if (!usuario) throw noAutenticado();
      req.usuario = usuario;
    });
    privada.get('/api/yo', async (req) => ({ usuario: req.usuario }));
    privada.get('/api/zonas', async () => ({ zonas: ZONAS }));
    privada.get('/api/ajustes', async () => ({ ajustes: await leerAjustes(pool) }));
    rutasCuenta(privada, pool);
    rutasPerros(privada, pool);
    rutasProveedor(privada, pool);
    rutasDisponibilidad(privada, pool);
    rutasBuscar(privada, pool);
    rutasAgendables(privada, pool);
    rutasHorario(privada, pool);
    rutasSolicitudes(privada, pool);
    rutasGanancias(privada, pool);
    rutasMapa(privada, pool, google, opciones.geocodificador !== null);
    rutasDirecciones(privada, pool, opciones.geocodificador, opciones.limiteDiario);
    await privada.register(rutasFotos, { pool });
    await privada.register(rutasAdmin, { pool });
  });

  const hayWeb = existsSync(`${WEB}/index.html`);
  if (hayWeb) {
    const indice = await readFile(`${WEB}/index.html`, 'utf8');
    await app.register(estaticos, {
      root: WEB,
      wildcard: false,
      index: false,
      globIgnore: ['index.html'], // Lo entrega la ruta de más abajo, con el nonce de cada respuesta.
      cacheControl: false,
      setHeaders: (res, ruta) => {
        res.header('cache-control', ruta.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
    app.setNotFoundHandler((req, res) => {
      if (esApi(req.url) || req.url.startsWith('/assets/') || !['GET', 'HEAD'].includes(req.method)) throw noEncontrado();
      // En modo google la página no se guarda en caché: el nonce cambia en cada respuesta.
      // Google Maps copia a los estilos que inserta el nonce del primer <style nonce> del documento: sin él, la CSP los bloquea
      // y los controles del mapa quedan encimados. Solo en modo google; en modo simulado un <style> en línea violaría la CSP.
      const html = google ? indice.replace('</head>', '<style></style></head>').replace(/<(script|link(?= rel="(?:modulepreload|stylesheet)"))/g, `<$1 nonce="${req.nonce}"`).replace('<style>', `<style nonce="${req.nonce}">`) : indice;
      return res.code(200).type('text/html; charset=utf-8').header('cache-control', google ? 'no-store' : 'no-cache').send(html);
    });
  } else {
    app.setNotFoundHandler(() => { throw noEncontrado(); });
  }
  return app;
}

/** Escucha y cierra en orden al recibir una señal de término. */
export async function servir(app: FastifyInstance, pool: pg.Pool, host: string, port: number): Promise<void> {
  let cerrando = false;
  for (const senal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(senal, () => {
      if (cerrando) return;
      cerrando = true;
      void app.close().then(() => pool.end()).then(() => process.exit(0));
    });
  }
  await app.listen({ host, port });
}
