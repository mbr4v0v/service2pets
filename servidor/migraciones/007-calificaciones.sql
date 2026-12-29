-- Parte 4, calificaciones (D9, R11, R12): una por servicio terminado, hecha por su dueño. Conserva todos los datos.
create table calificaciones (
  solicitud_id uuid primary key references solicitudes on delete cascade,
  proveedor_id uuid not null references proveedores on delete cascade,
  estrellas smallint not null check (estrellas between 1 and 5),
  creada_en timestamptz not null default ahora()
);
create index on calificaciones (proveedor_id);
