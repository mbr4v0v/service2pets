import { useEffect } from 'react';
import { Link } from 'react-router';
import { Cargando, Etiqueta, Pagina } from '../componentes.tsx';
import { useApp } from '../contexto.tsx';

export function Inicio() {
  const { usuario, listo, recargar } = useApp();
  // El administrador pudo cambiar el estado de la postulación desde la última consulta.
  useEffect(() => { void recargar(); }, [recargar]);
  if (!listo) return <Cargando />;
  if (!usuario) {
    return (
      <Pagina titulo="Paseos y cuidado para tu perro en el centro de Santiago">
        <p className="bajada">Registra a tu perro o postula para pasear y cuidar perros cerca de Metro Santa Ana.</p>
        <div className="acciones">
          <Link className="boton" to="/registro">Crear cuenta</Link>
          <Link className="boton boton-claro" to="/entrar">Ya tengo cuenta</Link>
        </div>
        <h2>Qué puedes hacer en esta versión</h2>
        <ul className="lista-simple">
          <li><strong>Si tienes un perro:</strong> crea su ficha con vacunas, conducta y contacto de emergencia.</li>
          <li><strong>Si quieres pasear o cuidar:</strong> postula, define tus servicios y precios, y espera la revisión.</li>
          <li><strong>Para ver quién está cerca:</strong> entra a Buscar y mira en un mapa a los proveedores disponibles.</li>
        </ul>
        <p>Ya puedes pedir un paseo o un cuidado a un proveedor disponible y seguir el servicio desde la app.</p>
      </Pagina>
    );
  }
  return (
    <Pagina titulo={`Hola, ${usuario.nombre}`}>
      <div className="tarjetas">
        <Link className="tarjeta" to="/buscar">
          <h2>Buscar</h2>
          <p>Mira en un mapa quién está disponible cerca de ti.</p>
        </Link>
        <Link className="tarjeta" to="/perros">
          <h2>Mis perros</h2>
          <p>Crea y actualiza sus fichas.</p>
        </Link>
        <Link className="tarjeta" to={usuario.estadoProveedor ? '/proveedor' : '/proveedor/postulacion'}>
          <h2>Proveedor</h2>
          {usuario.estadoProveedor
            ? <p>Tu postulación: <Etiqueta estado={usuario.estadoProveedor} /></p>
            : <p>Postula para pasear y cuidar perros.</p>}
        </Link>
        {usuario.esAdmin && (
          <Link className="tarjeta" to="/admin">
            <h2>Administrar</h2>
            <p>Revisa postulaciones y cambia los ajustes.</p>
          </Link>
        )}
      </div>
    </Pagina>
  );
}
