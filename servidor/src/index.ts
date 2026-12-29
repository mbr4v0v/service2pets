import { crearApp, servir } from './app.ts';
import { conectar, migrar } from './bd.ts';
import { opcionesDeEntorno } from './configuracion.ts';

if (process.env.BD_CONTRASENA?.startsWith('***')) throw new Error('Cambia los valores *** de .env por contraseñas propias.');

const pool = conectar();
await migrar(pool);
await servir(await crearApp(pool, opcionesDeEntorno()), pool, process.env.HOST || '127.0.0.1', Number(process.env.PUERTO || 8080));
