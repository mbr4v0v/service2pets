-- Etapa 2B: solicitudes de servicio inmediato, su historial, reportes y autorización veterinaria.
-- Solo agrega: no cambia ni borra nada de las etapas anteriores.

-- S6: una autorización por cuenta, que se puede modificar.
create table autorizaciones_veterinarias (
  usuario_id uuid primary key references usuarios on delete cascade,
  monto_maximo integer not null check (monto_maximo between 10000 and 2000000),
  autorizada_en timestamptz not null default now()
);

create table solicitudes (
  id uuid primary key default gen_random_uuid(),
  dueno_id uuid not null references usuarios on delete cascade,
  proveedor_id uuid not null references proveedores on delete cascade,
  -- Un perro con solicitud abierta no se puede eliminar; después, la solicitud conserva su copia.
  perro_id uuid references perros on delete set null,
  servicio text not null check (servicio in ('paseo30', 'paseo60', 'cuidado')),
  estado text not null check (estado in ('solicitada', 'confirmada', 'en_camino', 'en_curso', 'terminada', 'rechazada', 'vencida', 'cancelada')),
  -- R8 y R10: copia del precio al solicitar; la comisión se redondea y el resto es del proveedor.
  precio integer not null check (precio > 0),
  comision integer not null check (comision >= 0),
  pago_proveedor integer not null check (pago_proveedor >= 0),
  nota text,
  primer_encuentro boolean not null,
  creada_en timestamptz not null default now(),
  vence_en timestamptz not null,
  actualizada_en timestamptz not null default now(),
  motivo text,
  cancelada_por text check (cancelada_por in ('dueno', 'proveedor', 'administrador')),
  con_costo boolean not null default false,
  nota_final text,
  foto_final_id uuid references fotos on delete set null,
  -- Copia del perro (ficha), de la dirección y de la autorización veterinaria al solicitar.
  perro jsonb not null,
  direccion_texto text not null,
  direccion_detalle text,
  -- Las coordenadas de la copia se borran al llegar a un estado final (S4, T9).
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  autorizacion_monto integer not null,
  check ((lat is null) = (lng is null))
);
create index on solicitudes (dueno_id, creada_en desc);
create index on solicitudes (proveedor_id, creada_en desc);
create index on solicitudes (estado, vence_en);
create index on solicitudes (foto_final_id) where foto_final_id is not null;
-- Un perro, una sola solicitud abierta; un proveedor, un solo servicio activo (R4). Sin carreras posibles.
create unique index solicitudes_perro_abierta on solicitudes (perro_id)
  where estado in ('solicitada', 'confirmada', 'en_camino', 'en_curso');
create unique index solicitudes_proveedor_activa on solicitudes (proveedor_id)
  where estado in ('confirmada', 'en_camino', 'en_curso');

-- Cada cambio de estado: quién y cuándo. Sin posiciones.
create table solicitud_historial (
  id bigint generated always as identity primary key,
  solicitud_id uuid not null references solicitudes on delete cascade,
  estado text not null,
  por text not null check (por in ('dueno', 'proveedor', 'administrador', 'sistema')),
  en timestamptz not null default now()
);
create index on solicitud_historial (solicitud_id, id);

-- C7 y D8: emergencias del proveedor y problemas del dueño.
create table reportes (
  id uuid primary key default gen_random_uuid(),
  solicitud_id uuid not null references solicitudes on delete cascade,
  autor_id uuid references usuarios on delete set null,
  tipo text not null check (tipo in ('emergencia', 'problema')),
  descripcion text not null,
  estado text not null default 'abierto' check (estado in ('abierto', 'resuelto')),
  creado_en timestamptz not null default now(),
  nota_resolucion text,
  resuelto_por uuid references usuarios on delete set null,
  resuelto_en timestamptz
);
create index on reportes (solicitud_id);
create index on reportes (estado, tipo, creado_en);
