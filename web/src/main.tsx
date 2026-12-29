import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';
import { ProveedorCompartir } from './compartir.tsx';
import { ProveedorApp } from './contexto.tsx';
import { ProveedorSolicitudes } from './solicitudes.tsx';
import './estilos.css';

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    {/* Sin transiciones, salir cambia la ruta y la sesión a la vez y no pasa por la pantalla de Entrar. */}
    <BrowserRouter useTransitions={false}>
      <ProveedorApp>
        <ProveedorCompartir>
          <ProveedorSolicitudes>
            <App />
          </ProveedorSolicitudes>
        </ProveedorCompartir>
      </ProveedorApp>
    </BrowserRouter>
  </StrictMode>,
);
