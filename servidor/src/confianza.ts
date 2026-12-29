import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';

const normalizar = (ip: string) => ip.replace(/^::ffff:/, '');
const primero = (cabecera: string | string[] | undefined) => [cabecera].flat()[0]?.split(',')[0]?.trim();

/**
 * Qué se acepta de las cabeceras `X-Forwarded-*`: solo si la conexión viene del servicio `https` de Compose
 * (se resuelve su dirección por nombre), no de cualquier dirección privada.
 */
export function crearConfianza(servicio: string | null) {
  let direcciones = new Set<string>();
  let vigenteHasta = 0;
  const delServicio = async (req: FastifyRequest): Promise<boolean> => {
    if (!servicio) return false;
    if (Date.now() > vigenteHasta) {
      try {
        direcciones = new Set((await lookup(servicio, { all: true })).map((d) => normalizar(d.address)));
      } catch {
        direcciones = new Set();
      }
      vigenteHasta = Date.now() + 15_000;
    }
    return direcciones.has(normalizar(req.socket.remoteAddress ?? ''));
  };
  return {
    /** La petición llegó por HTTPS. */
    async esHttps(req: FastifyRequest): Promise<boolean> {
      return primero(req.headers['x-forwarded-proto'])?.toLowerCase() === 'https' && delServicio(req);
    },
    /** IP de quien se conecta. Hay que pedirla al recibir la petición: con la conexión cerrada ya no se conoce. */
    async ip(req: FastifyRequest): Promise<string> {
      const conexion = normalizar(req.socket.remoteAddress ?? '');
      const declarada = normalizar(primero(req.headers['x-forwarded-for']) ?? '');
      const ip = isIP(declarada) && await delServicio(req) ? declarada : conexion;
      return ip.split('%')[0]!; // `inet` no admite la zona de las direcciones IPv6 locales.
    },
  };
}
