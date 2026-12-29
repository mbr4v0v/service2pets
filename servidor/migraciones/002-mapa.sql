-- Etapa 2A: disponibilidad y posición del proveedor, direcciones del dueño y uso diario de Google.
-- Solo agrega: no cambia ni borra nada de la etapa 1.

alter table proveedores add column disponible boolean not null default false;

-- Una sola posición por proveedor, sin historial (T9). No se guarda la precisión.
create table proveedor_posiciones (
  proveedor_id uuid primary key references proveedores on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  actualizado_en timestamptz not null default now()
);
create index on proveedor_posiciones (actualizado_en);

create table direcciones (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references usuarios on delete cascade,
  nombre text not null,
  texto text not null,
  detalle text,
  -- Las coordenadas obtenidas de Google se borran a los 30 días (G4); el identificador del lugar se conserva.
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  origen text not null check (origen in ('google', 'gps', 'mapa')),
  place_id text,
  coordenadas_en timestamptz not null default now(),
  creado_en timestamptz not null default now(),
  check ((lat is null) = (lng is null)),
  check (origen <> 'google' or place_id is not null)
);
create index on direcciones (usuario_id);

-- Llamadas a Google por día de Chile; sobrevive a los reinicios de la app.
create table google_uso (
  dia date primary key,
  llamadas integer not null
);

create index on fotos (creado_en);
