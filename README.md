# Service2Pets: paseo y cuidado de perros

<img src="docs/manuales/imagenes/portada.jpg" width="420" alt="Un perro feliz en el pasto, junto a un celular con el mapa de la app">

Web para celular donde el dueño de un perro ve en un mapa a los proveedores de paseo y cuidado cercanos, y pide un servicio para ahora o para otro día. React, TypeScript, Node (Fastify), PostgreSQL y Docker.

| Buscar | En camino | Proveedor | Administrador |
|:-:|:-:|:-:|:-:|
| <img src="docs/manuales/imagenes/05-buscar.jpg" width="180" alt="Buscar en el mapa"> | <img src="docs/manuales/imagenes/14-en-camino.jpg" width="180" alt="El proveedor viene en camino"> | <img src="docs/manuales/imagenes/12-pedido.jpg" width="180" alt="Llega un pedido"> | <img src="docs/manuales/imagenes/33-pagos.jpg" width="180" alt="Pagos"> |

**No está lista para clientes reales.** El dinero es simulado, los correos quedan en un buzón interno, al cambiar la contraseña se aceptan solo 4 caracteres y los términos no los ha revisado un abogado.

## Instalar

Necesitas Linux con Docker y Git.

```bash
git clone https://github.com/mbr4v0v/service2pets.git
cd service2pets
./instalar.sh
```

Abre `http://localhost:8080`. El instalador crea las contraseñas de tu copia en el archivo `.env`: en este repositorio no hay ninguna, y donde va una se escribe `***`. No necesitas cuenta de Google: sin clave, la app usa un mapa dibujado.

| Manual | Para qué |
|---|---|
| [En tu equipo o red local](docs/manuales/instalacion-local.md) | Paso a paso, con los celulares en el mismo wifi |
| [En Google Cloud](docs/manuales/instalacion-google-cloud.md) | Paso a paso, con dominio propio |
| [Manual de uso](docs/manuales/uso.md) | Cliente, proveedor y administrador, con pantallas |
