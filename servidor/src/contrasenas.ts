import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// Parámetros equivalentes a los recomendados por OWASP; usan 32 MB por cálculo.
const N = 2 ** 15;
const R = 8;
const P = 3;

function derivar(contrasena: string, sal: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((ok, falla) => {
    scrypt(contrasena, sal, 32, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (e, clave) => (e ? falla(e) : ok(clave)));
  });
}

export async function cifrar(contrasena: string): Promise<string> {
  const sal = randomBytes(16);
  const clave = await derivar(contrasena, sal, N, R, P);
  return ['scrypt', N, R, P, sal.toString('base64'), clave.toString('base64')].join('$');
}

let senuelo: Promise<string> | undefined;

/** Sin hash hace el mismo trabajo, para no revelar por el tiempo si el correo existe. */
export async function verificar(contrasena: string, hash: string | undefined): Promise<boolean> {
  const real = hash ?? await (senuelo ??= cifrar(randomBytes(16).toString('hex')));
  const [, n, r, p, sal, clave] = real.split('$');
  const esperada = Buffer.from(clave!, 'base64');
  const obtenida = await derivar(contrasena, Buffer.from(sal!, 'base64'), Number(n), Number(r), Number(p));
  return timingSafeEqual(esperada, obtenida) && hash !== undefined;
}
