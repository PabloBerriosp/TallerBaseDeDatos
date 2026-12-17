# Productora de Eventos · Seguimiento económico de eventos masivos

Aplicación web para consolidar la información económica de cada show de una productora de eventos: presupuesto original y sus revisiones, gastos con sus documentos de respaldo, pagos, ingresos y ventas de las ticketeras, con indicadores de desviación de costos y cobertura documental.

Autores: Pablo Berríos · Julio Paz · Fernando Ríos

**Aplicación publicada:** https://productora-eventos-tbd.onrender.com  
**Base de datos:** Neon (PostgreSQL 18), región AWS US West 2, zona horaria America/Santiago.

## Arquitectura

```
Navegador ──HTTP──▶ Render (Node.js + Express, MVC) ──SQL con parámetros──▶ Neon (PostgreSQL)
                     rutas → controladores → modelos               tablas, triggers, procedimientos
                                  ↓                                y vistas analíticas
                               vistas HTML
```

- **Base de datos (Neon):** guarda los datos y también las reglas del negocio. Las restricciones, los triggers y los procedimientos almacenados rechazan cualquier dato inválido, venga de la aplicación o de otro cliente. Los indicadores se calculan en vistas.
- **Aplicación (Render):** Express con arquitectura Modelo–Vista–Controlador. Solo los modelos contienen SQL; los controladores coordinan y traducen los errores del motor a mensajes; las vistas generan el HTML.
- **Conexión:** la aplicación entra con el usuario `productora_app`, que puede leer, insertar y actualizar, pero no borrar. La cadena de conexión está en la variable secreta `DATABASE_URL` de Render.
- **Despliegue:** Render publica automáticamente cada cambio que llega a la rama `main`. En el plan gratuito, el servicio se suspende tras 15 minutos sin visitas y la primera carga posterior tarda cerca de un minuto; los datos no se pierden porque están en Neon.

## Estructura

```
sql/
  schema.sql      DDL: 20 tablas (UUID en transaccionales, BIGINT en maestras), PK/FK/UNIQUE/CHECK,
                  EXCLUDE con tstzrange, JSONB validado, partición por año, triggers (RGN y auditoría)
  procedures.sql  Procedimientos almacenados (CALL): pago, conciliación, gasto desde documento,
                  nueva revisión de presupuesto y cierre de evento
  seed.sql        DML: poblado realista con casos borde
  views.sql       Vistas analíticas (Q1–Q4, KPI 1, KPI 2, alertas, resultado) y fn_q4
  roles.sql       Roles por área según la matriz RACI, permisos por columna, RLS y usuario de la app
  tests.sql       28 casos de control sobre restricciones, triggers, procedimientos y diseño físico
src/
  config/db.js         Pool de conexión leído desde .env
  models/              Repositorios: único lugar con SQL (consultas parametrizadas $1, $2…)
  controllers/         Orquestan modelo ↔ vista; traducen errores del motor
  views/               Renderizan HTML (sin acceso a datos)
  routes/index.js      URL → acción del controlador
  utils/               Formato, escape HTML y traducción de errores
public/estilos.css
docs/                  Informe del proyecto, diagramas y capturas de la aplicación
```

## Requisitos

- Node.js 18 o superior
- PostgreSQL 16 o superior y el cliente `psql`

## Puesta en marcha local

1. **Clonar e instalar dependencias**

   ```bash
   git clone https://github.com/PabloBerriosp/TallerBaseDeDatos.git
   cd TallerBaseDeDatos
   npm install
   ```

2. **Crear la base de datos**

   ```bash
   createdb productora_db
   psql -d productora_db -v ON_ERROR_STOP=1 -f sql/schema.sql -f sql/procedures.sql -f sql/seed.sql -f sql/views.sql
   psql -d productora_db -v app_password='<clave-local>' -f sql/roles.sql
   ```

   `schema.sql` es re-ejecutable: elimina y recrea el esquema `productora`. Tras volver a ejecutarlo hay que cargar de nuevo los demás scripts en el mismo orden. `roles.sql` crea un rol por área de la matriz RACI (administración, contabilidad, tesorería, finanzas, gerencia, auditor externo) y el usuario `productora_app`, que puede leer, insertar y actualizar, pero no borrar; úsalo en el `.env`. Requiere las extensiones `pgcrypto` y `btree_gist`, que `schema.sql` crea (disponibles en Neon y Supabase).

3. **(Opcional) Verificar las reglas del motor**

   ```bash
   psql -d productora_db -f sql/tests.sql
   ```

   Cada línea debe comenzar con `OK`. El script trabaja dentro de una transacción y la revierte al final.

4. **Configurar credenciales**

   ```bash
   cp .env.example .env
   # editar .env con el usuario y la clave de PostgreSQL locales
   ```

   El archivo `.env` está en `.gitignore`; en el repositorio solo se versiona `.env.example`.

5. **Levantar la aplicación**

   ```bash
   npm start
   ```

   Abrir <http://localhost:3000>.

## Funcionalidades

| Módulo | Ruta | Operaciones |
|---|---|---|
| Eventos, Recintos, Artistas, Contrapartes, Categorías | `/eventos`, `/recintos`, … | Crear, listar (con nombres de las FK), editar sin tocar la PK, **baja lógica** y reactivación |
| Presupuestos | `/presupuestos` | Nueva revisión en borrador (`sp_nueva_revision_presupuesto`), editar líneas del borrador, validar |
| Documentos | `/documentos` | Cargar documento (el trigger resuelve el proyecto), conciliar con un gasto (`sp_conciliar_registro`), crear gasto desde el documento, observar o descartar |
| Gastos | `/gastos` | Registrar (PENDIENTE), editar, validar con revisor distinto, anular con motivo, pagar (`sp_registrar_pago`) |
| Cierre de evento | botón **Cerrar** en `/eventos` | `sp_cerrar_evento` cierra solo si no quedan pendientes |
| Reportes | `/reportes` | Q1–Q4, KPI 1, KPI 2, alertas de sobrecosto y resultado económico |
| API JSON | `/api/reportes/<clave>`, `/api/gastos`, `/api/eventos`, … | Lectura en JSON |

Claves de reporte: `q1`, `q2`, `q3`, `q4`, `q4c`, `kpi1`, `alertas`, `kpi2`, `resultado`. La división con parámetros completos está en `/reportes/division?tipo=CONCIERTO&d1=2026-01-01&d2=2027-01-01`.

## Publicación en la nube (Neon + Render)

1. **Base de datos en [Neon](https://neon.tech):** crear un proyecto (PostgreSQL 16 o superior), copiar la *connection string* y cargar los scripts:

   ```bash
   psql "<connection-string>" -v ON_ERROR_STOP=1 -f sql/schema.sql -f sql/procedures.sql -f sql/seed.sql -f sql/views.sql
   psql "<connection-string>" -v app_password='<clave>' -f sql/roles.sql
   ```

2. **Aplicación en [Render](https://render.com):** crear un servicio web desde este repositorio, con `npm install` como comando de construcción y `npm start` como comando de inicio (o *New → Blueprint*, que usa `render.yaml`). Cargar la variable secreta `DATABASE_URL` con la conexión del usuario `productora_app` y `DB_SCHEMA=productora`.

Ninguna credencial queda en el repositorio: en local van en `.env` (ignorado por Git) y en la nube en el panel del proveedor.

## Decisiones de diseño

- **Nomenclatura corporativa**: cada columna lleva el prefijo de 3 letras de su tabla (`rec_`, `eve_`, `gas_`…). Una FK conserva el nombre de la PK que referencia (`gasto.eve_codigo`), lo que permite escribir los cruces con `JOIN … USING`.
- **Sin `ON DELETE CASCADE`**: las FK son RESTRICT. Las tablas maestras tienen `xxx_activo` y `xxx_fecha_baja`, con un CHECK que exige coherencia entre ambas.
- **La BD se protege a sí misma**: duplicados (UNIQUE), dominios (CHECK) y reglas de negocio RGN01–RGN09 (triggers) se validan en el motor; el backend solo traduce el error a un mensaje.
- **Sin inyección SQL**: todo acceso pasa por `db.query(texto, parametros)` con marcadores `$n`. Los nombres de vistas y columnas filtrables provienen de una lista blanca fija en `reporteModel.js`.
- **Triggers y procedimientos**: los triggers reaccionan solos a cada INSERT/UPDATE (por ejemplo, resolver el código de proyecto de un documento o impedir un sobrepago); los procedimientos se invocan con `CALL` desde la aplicación o de forma programada y usan `SELECT … FOR UPDATE` para que dos usuarios no paguen ni concilien el mismo gasto a la vez.
- **Consultas analíticas en vistas**: el controlador nunca contiene SQL analítico; el modelo ejecuta `SELECT * FROM vw_… WHERE … = $1`. Los indicadores se filtran por período con parámetros sobre la fecha del show.
- **Tipos de datos**: UUID como clave de las tablas transaccionales y BIGINT IDENTITY en las maestras; `NUMERIC(14,0)` para montos en CLP; `TIMESTAMPTZ` para instantes; `TSTZRANGE` con una restricción `EXCLUDE` para que un recinto no tenga dos montajes a la vez; `JSONB` validado con CHECK e índice GIN para los datos propios de cada fuente documental.
- **Normalización**: el esquema está en FNBC; por ejemplo, la ciudad depende de la comuna, por eso `comuna` es una tabla aparte.
- **Auditoría**: un trigger guarda en `auditoria_gasto` la versión anterior y la nueva de cada cambio de un gasto, con el usuario y el instante.
- **Seguridad**: un rol por área (administración, contabilidad, tesorería, finanzas, gerencia y auditor externo) con el mínimo privilegio, permisos por columna y Row-Level Security: el auditor externo solo ve los gastos de eventos cerrados.
- **Concurrencia y volumen**: los procedimientos bloquean con `SELECT … FOR UPDATE` siempre en el mismo orden (evento → gasto → documento) para evitar interbloqueos; `corte_venta` está particionada por año.
