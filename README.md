# Productora de Eventos · Seguimiento económico de eventos masivos

Proyecto semestral de **Taller de Base de Datos (USACH, 2-2026)**, Hito 2: implementación física en PostgreSQL, backend MVC con Express.js y consultas analíticas encapsuladas en vistas.

Integrantes: Pablo Berríos · Julio Paz · Fernando Ríos — Docente: José Guerra

**Aplicación publicada:** https://productora-eventos-tbd.onrender.com (Render, plan gratuito: si estuvo 15 minutos sin visitas, la primera carga tarda cerca de un minuto).  
**Base de datos:** Neon (PostgreSQL 18), región AWS US West 2, zona horaria America/Santiago.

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
docs/capturas/         Capturas usadas en el informe
```

## Requisitos

- Node.js 18 o superior
- PostgreSQL 14 o superior (probado en 16) y el cliente `psql`

## Puesta en marcha local

1. **Clonar e instalar dependencias**

   ```bash
   git clone <url-del-repositorio>
   cd productora-eventos-tbd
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

## Publicación gratuita en la nube (Neon + Render)

La idea es que el profesor entre por una URL. Ambos servicios tienen plan gratuito sin tarjeta.

1. **Base de datos en [Neon](https://neon.tech)**: crear un proyecto (PostgreSQL 16 o superior; el despliegue actual usa 18), copiar la *connection string* y cargar los scripts desde tu computador:

   ```bash
   psql "<connection-string>" -v ON_ERROR_STOP=1 -f sql/schema.sql -f sql/procedures.sql -f sql/seed.sql -f sql/views.sql
   ```

2. **Aplicación en [Render](https://render.com)**: *New → Blueprint* sobre este repositorio (usa `render.yaml`). En el panel, cargar la variable secreta `DATABASE_URL` con la connection string de Neon. Render entrega una URL pública `https://productora-eventos-tbd.onrender.com`.
3. El plan gratuito de Render apaga el servicio tras 15 minutos sin tráfico; la primera visita tarda cerca de un minuto en despertarlo. Neon (gratis, sin tarjeta) entrega 1 GB por proyecto, de sobra para este poblado. Conviene abrir la URL unos minutos antes de mostrarla.

Ninguna credencial queda en el repositorio: en local van en `.env` (ignorado por Git) y en la nube en el panel del proveedor.

## Reparto del trabajo y commits

El profesor revisará el historial de Git y preguntará a cada integrante qué hizo. Cada persona debe hacer sus propios commits sobre su parte:

| Integrante | Parte sugerida |
|---|---|
| Pablo Berríos | `sql/schema.sql`, `sql/procedures.sql`, `sql/tests.sql` (modelo físico, triggers y procedimientos) |
| Julio Paz | `src/models`, `src/controllers`, `src/routes`, `sql/roles.sql` (backend MVC y seguridad) |
| Fernando Ríos | `sql/seed.sql`, `sql/views.sql`, `src/views`, despliegue (datos, KPIs y reportes) |

## Prácticas del curso aplicadas

| Clase | Práctica | Dónde |
|---|---|---|
| 1E | División con doble NOT EXISTS y con HAVING COUNT | `vw_q4_*`, `fn_q4_contrapartes_todos` |
| 3 | KPIs calculados por vistas | `vw_kpi1_*`, `vw_kpi2_*` |
| 4 | Normalización hasta FNBC (comuna → ciudad) | tabla `comuna` |
| 4B | UUID en transaccionales, BIGINT en maestras | todas las PK |
| 4B | NUMERIC para dinero, TIMESTAMPTZ, TSTZRANGE con EXCLUDE | `*_clp`, `eve_periodo_uso` |
| 4B | JSONB con CHECK e índice GIN | `registro_origen.reg_metadata` |
| 4B | Borrado lógico y auditoría (system versioning emulado) | `*_activo`, `auditoria_gasto` |
| 4B | RACI → GRANT, mínimo privilegio, Row-Level Security | `sql/roles.sql` |
| 4B | Sanity checks del DDL | `sql/tests.sql` |
| C | `SELECT … FOR UPDATE`, orden de bloqueo, particionamiento | `sql/procedures.sql`, `corte_venta` |

## Decisiones de diseño

- **Nomenclatura corporativa**: cada columna lleva el prefijo de 3 letras de su tabla (`rec_`, `eve_`, `gas_`…). Una FK conserva el nombre de la PK que referencia (`gasto.eve_codigo`), lo que permite escribir los cruces con `JOIN … USING`.
- **Sin `ON DELETE CASCADE`**: las FK son RESTRICT. Las tablas maestras tienen `xxx_activo` y `xxx_fecha_baja`, con un CHECK que exige coherencia entre ambas.
- **La BD se protege a sí misma**: duplicados (UNIQUE), dominios (CHECK) y reglas de negocio RGN01–RGN09 (triggers) se validan en el motor; el backend solo traduce el error a un mensaje.
- **Sin inyección SQL**: todo acceso pasa por `db.query(texto, parametros)` con marcadores `$n`. Los nombres de vistas y columnas filtrables provienen de una lista blanca fija en `reporteModel.js`.
- **Triggers y procedimientos**: los triggers reaccionan solos a cada INSERT/UPDATE (por ejemplo, resolver el código de proyecto de un documento o impedir un sobrepago); los procedimientos se invocan con `CALL` desde la aplicación o de forma programada y usan `SELECT … FOR UPDATE` para que dos usuarios no paguen ni concilien el mismo gasto a la vez.
- **Consultas analíticas en vistas**: el controlador nunca contiene SQL analítico; el modelo ejecuta `SELECT * FROM vw_… WHERE … = $1`.
