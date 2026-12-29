import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router';
import { api, mensajeDe } from './api.ts';
import { Cargando, Fallo, Pagina } from './componentes.tsx';
import { useCompartir } from './compartir.tsx';
import { useApp } from './contexto.tsx';
import { FranjaLlegada } from './llegada.tsx';
import { FranjaAvisos } from './solicitudes.tsx';
import { AdminAjustes } from './paginas/AdminAjustes.tsx';
import { AdminReportes, AdminServicio, AdminServicios } from './paginas/AdminServicios.tsx';
import { AdminProveedor, AdminProveedores } from './paginas/AdminProveedores.tsx';
import { Agenda } from './paginas/Agenda.tsx';
import { AdminPagos, AdminPagosProveedor } from './paginas/AdminPagos.tsx';
import { AdminPersona, AdminPersonas } from './paginas/AdminPersonas.tsx';
import { Olvide, Recuperar } from './paginas/Recuperar.tsx';
import { GananciasProveedor } from './paginas/Ganancias.tsx';
import { Buscar } from './paginas/Buscar.tsx';
import { Entrar, MiCuenta, Registro } from './paginas/Cuenta.tsx';
import { Inicio } from './paginas/Inicio.tsx';
import { FichaPerro, MisPerros } from './paginas/Perros.tsx';
import { Servicios } from './paginas/Servicios.tsx';
import { Solicitar } from './paginas/Solicitar.tsx';
import { EstadoProveedor, MiPerfil, PerfilProveedor, Postulacion } from './paginas/Proveedor.tsx';
import { Terminos } from './paginas/Terminos.tsx';

function Marco() {
  const { usuario, setUsuario, avisar } = useApp();
  const { detener } = useCompartir();
  const navegar = useNavigate();
  const [saliendo, setSaliendo] = useState(false);
  const { pathname } = useLocation();
  // Todo /proveedor es modo proveedor (verde); /cuenta y /terminos conservan el modo desde el que se entró; el resto es cliente (azul).
  const modoAnterior = useRef<'cliente' | 'proveedor'>('cliente');
  const enProveedor = pathname === '/proveedor' || pathname.startsWith('/proveedor/');
  const conservaModo = pathname === '/cuenta' || pathname === '/terminos';
  const esProveedor = conservaModo ? modoAnterior.current === 'proveedor' : enProveedor;
  modoAnterior.current = esProveedor ? 'proveedor' : 'cliente';
  useLayoutEffect(() => {
    document.documentElement.dataset.tema = esProveedor ? 'proveedor' : 'cliente';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', esProveedor ? '#0B6B4B' : '#0B4FD9');
  }, [esProveedor]);
  useEffect(() => () => {
    delete document.documentElement.dataset.tema;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#0B4FD9');
  }, []);

  async function salir() {
    setSaliendo(true);
    detener(); // Deja de enviar la posición antes de cerrar la sesión.
    try {
      await api('DELETE', '/sesion');
      navegar('/');
      setUsuario(null);
      avisar('Cerraste tu sesión.');
    } catch (e) {
      avisar(mensajeDe(e));
    } finally {
      setSaliendo(false);
    }
  }

  return (
    <>
      <a className="saltar" href="#contenido">Ir al contenido</a>
      <p className="version">Versión de prueba: usa solo datos ficticios</p>
      <header>
        <div className="cabecera">
          <Link className="marca" to="/">Service2Pets</Link>
          {usuario ? (
            <div className="cabecera-acciones">
              <NavLink className="enlace-cabecera" to="/cuenta">Mi cuenta</NavLink>
              <button type="button" className="enlace-cabecera" onClick={salir} disabled={saliendo}>Salir</button>
            </div>
          ) : <NavLink className="enlace-cabecera" to="/entrar">Entrar</NavLink>}
        </div>
        {usuario && (
          <>
            <nav className="secciones" aria-label={esProveedor ? 'Menú del proveedor' : 'Menú del cliente'}>
              {esProveedor ? (
                <>
                  <NavLink to="/proveedor" end>Solicitudes</NavLink>
                  <NavLink to="/proveedor/agenda">Agenda</NavLink>
                  <NavLink to="/proveedor/ganancias">Ganancias</NavLink>
                  <NavLink to="/proveedor/datos">Mi perfil</NavLink>
                </>
              ) : (
                <>
                  <NavLink to="/buscar">Buscar</NavLink>
                  <NavLink to="/servicios">Servicios</NavLink>
                  <NavLink to="/perros">Mis perros</NavLink>
                </>
              )}
              {usuario.esAdmin && <NavLink to="/admin" aria-label="Administrar">Admin</NavLink>}
            </nav>
            <div className="panel-titulo">
              {esProveedor
                ? (pathname !== '/proveedor' ? <p className="modo-nombre">Panel del proveedor</p> : <div id="ranura-h1" className="modo-nombre" />)
                : <p className="modo-nombre">Cliente</p>}
              {esProveedor
                ? <Link className="boton-modo" to="/buscar">Cambiar a cliente</Link>
                : <Link className="boton-modo" to={usuario.estadoProveedor ? '/proveedor' : '/proveedor/postulacion'}>
                  {usuario.estadoProveedor ? 'Cambiar a proveedor' : 'Quiero ser proveedor'}
                </Link>}
            </div>
          </>
        )}
      </header>
      <FranjaAvisos />
      <FranjaLlegada />
      <main id="contenido" tabIndex={-1}><Outlet /></main>
      <footer><Link to="/terminos">Términos provisorios</Link></footer>
    </>
  );
}

function ConSesion({ admin = false }: { admin?: boolean }) {
  const { usuario, listo, errorInicial, recargar } = useApp();
  const { pathname } = useLocation();
  if (!listo) return <Cargando />;
  if (errorInicial) return <Fallo mensaje={errorInicial} reintentar={() => void recargar()} />;
  if (!usuario) return <Navigate to="/entrar" replace state={{ desde: pathname }} />;
  if (admin && !usuario.esAdmin) return <NoExiste />;
  return <Outlet />;
}

function MarcoAdmin() {
  return (
    <>
      <nav className="subsecciones" aria-label="Administración">
        <NavLink to="/admin/proveedores">Proveedores</NavLink>
        <NavLink to="/admin/personas">Personas</NavLink>
        <NavLink to="/admin/servicios">Servicios</NavLink>
        <NavLink to="/admin/pagos">Pagos</NavLink>
        <NavLink to="/admin/reportes">Reportes</NavLink>
        <NavLink to="/admin/ajustes">Ajustes</NavLink>
      </nav>
      <Outlet />
    </>
  );
}

function NoExiste() {
  return (
    <Pagina titulo="No encontramos esta página">
      <p>Puede que el enlace esté mal escrito o que la página ya no exista.</p>
      <Link className="boton" to="/">Ir al inicio</Link>
    </Pagina>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<Marco />}>
        <Route index element={<Inicio />} />
        <Route path="registro" element={<Registro />} />
        <Route path="entrar" element={<Entrar />} />
        <Route path="terminos" element={<Terminos />} />
        <Route path="olvide" element={<Olvide />} />
        <Route path="recuperar" element={<Recuperar />} />
        <Route element={<ConSesion />}>
          <Route path="buscar" element={<Buscar />} />
          <Route path="solicitar/:id" element={<Solicitar />} />
          <Route path="servicios" element={<Servicios />} />
          <Route path="perros" element={<MisPerros />} />
          <Route path="perros/nuevo" element={<FichaPerro />} />
          <Route path="perros/:id" element={<FichaPerro />} />
          <Route path="cuenta" element={<MiCuenta />} />
          <Route path="proveedor" element={<EstadoProveedor />} />
          <Route path="proveedor/agenda" element={<Agenda />} />
          <Route path="proveedor/ganancias" element={<GananciasProveedor />} />
          <Route path="proveedor/datos" element={<MiPerfil />} />
          <Route path="proveedor/postulacion" element={<Postulacion />} />
          <Route path="proveedor/perfil" element={<PerfilProveedor />} />
        </Route>
        <Route element={<ConSesion admin />}>
          <Route path="admin" element={<MarcoAdmin />}>
            <Route index element={<Navigate to="/admin/proveedores" replace />} />
            <Route path="proveedores" element={<AdminProveedores />} />
            <Route path="proveedores/:id" element={<AdminProveedor />} />
            <Route path="personas" element={<AdminPersonas />} />
            <Route path="personas/:id" element={<AdminPersona />} />
            <Route path="servicios" element={<AdminServicios />} />
            <Route path="servicios/:id" element={<AdminServicio />} />
            <Route path="pagos" element={<AdminPagos />} />
            <Route path="pagos/:id" element={<AdminPagosProveedor />} />
            <Route path="reportes" element={<AdminReportes />} />
            <Route path="ajustes" element={<AdminAjustes />} />
          </Route>
        </Route>
        <Route path="*" element={<NoExiste />} />
      </Route>
    </Routes>
  );
}
