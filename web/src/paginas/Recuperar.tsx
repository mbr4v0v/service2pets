import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ErrorApi, api } from '../api.ts';
import { Pagina } from '../componentes.tsx';
import { useApp } from '../contexto.tsx';
import { Formulario, Texto } from '../formulario.tsx';

export function Olvide() {
  return (
    <Pagina titulo="Contraseña olvidada" volver={{ a: '/entrar', texto: 'Entrar' }}>
      <p>Escríbele a quien administra la plataforma. Te enviará por WhatsApp un enlace para poner una contraseña nueva.</p>
      <p>El enlace llega al celular con el que creaste tu cuenta, sirve una sola vez y vence en una hora.</p>
      <p className="ayuda">Nadie de la plataforma te pedirá tu contraseña.</p>
    </Pagina>
  );
}

/** Se abre con el enlace que envía el administrador: /recuperar#token. */
export function Recuperar() {
  const { recargar } = useApp();
  const [token] = useState(() => window.location.hash.slice(1));
  const [nueva, setNueva] = useState('');
  const [repetida, setRepetida] = useState('');
  const [hecho, setHecho] = useState(false);
  // El enlace no queda a la vista ni en el historial.
  useEffect(() => { if (window.location.hash) window.history.replaceState(window.history.state, '', '/recuperar'); }, []);

  async function enviar() {
    if (nueva !== repetida) throw new ErrorApi(400, 'validacion', 'Revisa los datos marcados.', { repetida: 'Las contraseñas no coinciden.' });
    await api('POST', '/recuperar', { token, nueva });
    setHecho(true);
    // Si esa misma cuenta estaba abierta en este celular, su sesión se cerró: se actualiza la pantalla.
    await recargar();
  }

  if (hecho) {
    return (
      <Pagina titulo="Contraseña nueva">
        <p className="nota nota-ok" role="status">Listo, cambiaste tu contraseña. Cerramos tus sesiones en todos los dispositivos.</p>
        <Link className="boton" to="/entrar">Entrar</Link>
      </Pagina>
    );
  }
  return (
    <Pagina titulo="Contraseña nueva">
      {!token
        ? <p className="nota nota-error" role="alert">El enlace está incompleto. Ábrelo de nuevo desde el mensaje, o <Link to="/olvide">pide otro</Link>.</p>
        : (
          <Formulario boton="Guardar contraseña" enviar={enviar}>
            <Texto campo="nueva" etiqueta="Contraseña nueva" ayuda="Entre 4 y 128 caracteres." type="password" valor={nueva} cambiar={setNueva} autoComplete="new-password" />
            <Texto campo="repetida" etiqueta="Repite la contraseña nueva" type="password" valor={repetida} cambiar={setRepetida} autoComplete="new-password" />
          </Formulario>
        )}
    </Pagina>
  );
}
