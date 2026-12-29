-- Parte 3, pago simulado: pago de cada servicio (R9, R10), transferencias a proveedores (A5) y ganancias (C8).
-- Conserva todos los datos: solo agrega tablas y crea el pago de lo que ya existe. Todo el dinero es simulado, en pesos enteros.

create table transferencias (
  id uuid primary key default gen_random_uuid(),
  proveedor_id uuid not null references proveedores on delete cascade,
  monto integer not null check (monto > 0),
  referencia text check (referencia is null or char_length(referencia) <= 100),
  administrador_id uuid references usuarios on delete set null,
  en timestamptz not null default ahora()
);
create index on transferencias (proveedor_id, en desc);

-- Un pago por servicio. `retenido` al aceptar; `cerrado` al terminar o cancelar. Rechazadas y vencidas no tienen pago.
create table pagos (
  solicitud_id uuid primary key references solicitudes on delete cascade,
  proveedor_id uuid not null references proveedores on delete cascade,
  estado text not null default 'retenido' check (estado in ('retenido', 'cerrado')),
  total integer not null check (total > 0),
  cobrado integer check (cobrado >= 0),
  devuelto integer check (devuelto >= 0),
  comision integer check (comision >= 0),
  proveedor integer check (proveedor >= 0),
  tipo text check (tipo in ('servicio', 'cancelacion')),
  creado_en timestamptz not null default ahora(),
  cerrado_en timestamptz,
  transferencia_id uuid references transferencias,
  check (
    (estado = 'retenido' and cobrado is null and devuelto is null and comision is null and proveedor is null and tipo is null and cerrado_en is null)
    or (estado = 'cerrado' and cobrado is not null and devuelto is not null and comision is not null and proveedor is not null
        and tipo is not null and cerrado_en is not null
        and cobrado + devuelto = total and comision + proveedor = cobrado)
  ),
  -- Solo lo cobrado y cerrado puede estar transferido.
  check (transferencia_id is null or (estado = 'cerrado' and cobrado > 0))
);
create index on pagos (proveedor_id, cerrado_en desc) where estado = 'cerrado' and cobrado > 0;
create index on pagos (transferencia_id) where transferencia_id is not null;

-- Lo que ya existe: terminada, cerrado con sus montos; activo, retenido. Lo cancelado antes, rechazado y vencido no genera pago.
insert into pagos (solicitud_id, proveedor_id, estado, total, cobrado, devuelto, comision, proveedor, tipo, creado_en, cerrado_en)
select s.id, s.proveedor_id, 'cerrado', s.precio, s.precio, 0, s.comision, s.pago_proveedor, 'servicio', s.creada_en, s.actualizada_en
from solicitudes s where s.estado = 'terminada';

insert into pagos (solicitud_id, proveedor_id, estado, total, creado_en)
select s.id, s.proveedor_id, 'retenido', s.precio, s.actualizada_en
from solicitudes s where s.estado in ('confirmada', 'en_camino', 'en_puerta', 'en_curso');
