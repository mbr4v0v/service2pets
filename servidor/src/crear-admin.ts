import { crearAdministrador } from './administrador.ts';
import { conectar, migrar } from './bd.ts';

const { ADMIN_CORREO, ADMIN_CONTRASENA } = process.env;
if (!ADMIN_CORREO || !ADMIN_CONTRASENA) {
  console.error('Faltan ADMIN_CORREO y ADMIN_CONTRASENA en .env.');
  process.exit(1);
}
const pool = conectar();
try {
  await migrar(pool);
  await crearAdministrador(pool, ADMIN_CORREO, ADMIN_CONTRASENA);
  console.log('Administrador listo. Entra con los datos de .env.');
} finally {
  await pool.end();
}
