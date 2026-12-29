-- Límites por dirección IP: intentos de entrar y cuentas creadas. En IPv6 se guarda la red /64, que es lo que recibe una casa.
alter table intentos_acceso add column ip inet;
create index on intentos_acceso (ip, momento);

create table intentos_registro (
  id bigint generated always as identity primary key,
  ip inet not null,
  momento timestamptz not null default now()
);
create index on intentos_registro (ip, momento);
create index on intentos_registro (momento);
