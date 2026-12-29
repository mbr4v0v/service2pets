import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { ErrorApi, api } from '../api.ts';
import { Cargando, Datos, Pagina } from '../componentes.tsx';
import { useApp } from '../contexto.tsx';
import { Casilla, Formulario, Texto } from '../formulario.tsx';
import type { Perro, Usuario } from '../tipos.ts';

/** Al iniciar sesión vuelve a la pantalla que se había pedido, o al inicio. */
function useDestino(): string {
  const { state } = useLocation();
  return (state as { desde?: string } | null)?.desde ?? '/';
}

export function Registro() {
  const { usuario, listo, setUsuario, avisar } = useApp();
  const destino = useDestino();
  const { state } = useLocation();
  const [nombre, setNombre] = useState('');
  const [correo, setCorreo] = useState('');
  const [telefono, setTelefono] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [aceptaTerminos, setAcepta] = useState(false);
  if (!listo) return <Cargando />;
  if (usuario) return <Navigate to={destino} replace />;

  async function enviar() {
    const r = await api<{ usuario: Usuario }>('POST', '/registro', { nombre, correo, telefono, contrasena, aceptaTerminos });
    setUsuario(r.usuario);
    avisar('Tu cuenta está creada.');
  }

  return (
    <Pagina titulo="Crear cuenta">
      <p>Con la misma cuenta puedes registrar a tus perros y postular como proveedor.</p>
      <Formulario boton="Crear cuenta" enviar={enviar} campoPorCodigo={{ correo_existente: 'correo' }}>
        <Texto campo="nombre" etiqueta="Nombre" valor={nombre} cambiar={setNombre} autoComplete="name" />
        <Texto campo="correo" etiqueta="Correo" type="email" valor={correo} cambiar={setCorreo} autoComplete="email" />
        <Texto campo="telefono" etiqueta="Celular" ayuda="Por ejemplo, 9 1234 5678." type="tel" valor={telefono}
          cambiar={setTelefono} autoComplete="tel" />
        <Texto campo="contrasena" etiqueta="Contraseña" ayuda="Al menos 10 caracteres." type="password" valor={contrasena}
          cambiar={setContrasena} autoComplete="new-password" />
        <div className="campo">
          <Casilla campo="aceptaTerminos" marcada={aceptaTerminos} cambiar={setAcepta}>Acepto los términos provisorios</Casilla>
          <a href="/terminos" target="_blank" className="enlace-suelto">Leer los términos (se abre en otra pestaña)</a>
        </div>
      </Formulario>
      <p>¿Ya tienes cuenta? <Link to="/entrar" state={state}>Entra aquí</Link>.</p>
    </Pagina>
  );
}

export function Entrar() {
  const { usuario, listo, setUsuario } = useApp();
  const destino = useDestino();
  const { state } = useLocation();
  const navegar = useNavigate();
  const [correo, setCorreo] = useState('');
  const [contrasena, setContrasena] = useState('');
  if (!listo) return <Cargando />;
  if (usuario) return <Navigate to={destino} replace />;

  async function enviar() {
    const { usuario: u } = await api<{ usuario: Usuario }>('POST', '/sesion', { correo, contrasena });
    // Sin una página pedida, el proveedor aprobado que no tiene perros entra en modo proveedor; los demás, en modo cliente.
    if (destino === '/' && u.estadoProveedor === 'aprobado') {
      try {
        const { perros } = await api<{ perros: Perro[] }>('GET', '/perros');
        if (!perros.length) navegar('/proveedor', { replace: true });
      } catch { /* sin saber si tiene perros, entra en modo cliente */ }
    }
    setUsuario(u);
  }

  return (
    <Pagina titulo="Entrar">
      {destino !== '/' && <p className="nota">Inicia sesión para ver esa página.</p>}
      <Formulario boton="Entrar" enviar={enviar}>
        <Texto campo="correo" etiqueta="Correo" type="email" valor={correo} cambiar={setCorreo} autoComplete="email" />
        <Texto campo="contrasena" etiqueta="Contraseña" type="password" valor={contrasena} cambiar={setContrasena}
          autoComplete="current-password" />
      </Formulario>
      <p><Link to="/olvide">¿Olvidaste tu contraseña?</Link></p>
      <p>¿No tienes cuenta? <Link to="/registro" state={state}>Crea una aquí</Link>.</p>
    </Pagina>
  );
}

export function MiCuenta() {
  const { usuario, avisar } = useApp();
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [repetida, setRepetida] = useState('');
  const [hecho, setHecho] = useState(false);

  async function enviar() {
    setHecho(false);
    if (nueva !== repetida) throw new ErrorApi(400, 'validacion', 'Revisa los datos marcados.', { repetida: 'Las contraseñas nuevas no coinciden.' });
    await api('PUT', '/cuenta/contrasena', { actual, nueva });
    setActual('');
    setNueva('');
    setRepetida('');
    setHecho(true);
    avisar('Cambiaste tu contraseña.');
  }

  return (
    <Pagina titulo="Mi cuenta">
      <Datos filas={[['Nombre', usuario!.nombre], ['Correo', usuario!.correo]]} />
      <p className="ayuda">Puedes pedir una copia de tus datos o que los eliminemos: escríbele a quien administra la plataforma.</p>
      <h2>Cambiar mi contraseña</h2>
      {hecho && (
        <p className="nota nota-ok" role="status">Cambiaste tu contraseña. Cerramos tus sesiones en otros dispositivos; esta sigue abierta.</p>
      )}
      <Formulario boton="Cambiar contraseña" enviar={enviar} campoPorCodigo={{ contrasena_incorrecta: 'actual' }}>
        <Texto campo="actual" etiqueta="Contraseña actual" type="password" valor={actual} cambiar={setActual} autoComplete="current-password" />
        <Texto campo="nueva" etiqueta="Contraseña nueva" ayuda="Entre 4 y 128 caracteres, distinta de la actual." type="password" valor={nueva}
          cambiar={setNueva} autoComplete="new-password" />
        <Texto campo="repetida" etiqueta="Repite la contraseña nueva" type="password" valor={repetida} cambiar={setRepetida}
          autoComplete="new-password" />
      </Formulario>
    </Pagina>
  );
}
