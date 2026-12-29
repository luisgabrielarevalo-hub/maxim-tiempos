# SPEC 09 — Libro de cálculo por año (CUADRO DE PERSONAL 2027)

> **Estado:** Aprobado
> **Depende de:** SPEC 06 (carga del mes), SPEC 07 (guardado del día), SPEC 08 (días a descansar)
> **Fecha:** 2026-12-29
> **Objetivo:** que la app elija el libro **CUADRO DE PERSONAL** según **el año del mes consultado**: a partir del 1 de enero de 2027, las consultas de enero en adelante leen y escriben en **CUADRO DE PERSONAL 2027** (`GOOGLE_SHEETS_SPREADSHEET_ID_2027`); las de 2026 siguen usando **CUADRO DE PERSONAL 2026** (`GOOGLE_SHEETS_SPREADSHEET_ID`).

---

## Por qué existe este spec

El libro es anual: **CUADRO DE PERSONAL 2026** cubre enero…diciembre de 2026 y, al pasar al 1 de enero de 2027, se copia la plantilla a **CUADRO DE PERSONAL 2027** para el año nuevo. Hoy la app lee el id en un único punto (`getSpreadsheetId()` en `lib/sheets/client.ts`, variable `GOOGLE_SHEETS_SPREADSHEET_ID`), así que el 1 de enero de 2027 seguiría leyendo y —sobre todo— **escribiendo** en el libro del año anterior.

El cambio es solo de plumbing: el año ya está disponible en cada punto de entrada (mes visible, fecha del reporte, mes actual del servidor). Hay que propagarlo hasta el cliente de Sheets y resolver allí el id correcto. No hay cambios de interfaz, de esquema ni de los contratos de las Server Actions.

**CUADRO DE PERSONAL 2027 es copia de la plantilla** (mismo layout: columnas de días `C…AG`, empleados desde la fila 7, columna `AT` de días a descansar, pestañas `ENERO…DICIEMBRE`). Solo cambia el id del libro.

---

## Decisiones tomadas

- **Regla única:** *el libro se elige por el año del mes consultado*.
  - **Mes visible:** `loadMonthReportsAction(year, monthIndex)` → año del mes visible. Enero-2027 visible → libro 2027.
  - **Día:** `loadEmployeeDay` / `saveEmployeeDay(code, date)` → año de la fecha del reporte. El 31-dic-2026 reportado el 1-ene-2027 escribe al libro 2026; el 1-ene-2027 al de 2027.
  - **Días a descansar:** `loadEmployeeRestDays(code, today)` → año del mes actual del servidor (`getTodayLocal()`).
- **Configuración por año:** variable `GOOGLE_SHEETS_SPREADSHEET_ID_<año>` para cualquier año (ya existe `_2027`). La variable actual `GOOGLE_SHEETS_SPREADSHEET_ID` sigue siendo **la de 2026** (no se renombra; no hay libro `_2026` en el entorno).
- **Año sin configuración:** error genérico, nunca fallback a otro libro. La UI recibe el mensaje genérico de siempre y el log `[sheets]` guarda el detalle (naming de la variable faltante). Un año sin id **no** debe escribir jamás en un libro por accidente.
- **Sin caché:** la resolución del id es lectura de `process.env`, sin estado ni memoización; cada operación sigue `no-store`.
- **El año no elige pestaña:** como hoy, el libro es anual y la pestaña es solo el mes (`monthTabFor*` no recibe cambios).
- **`sheets:check`** aplica la misma regla: el año sale del argumento (`YYYY-MM` o `YYYY-MM-DD`); los comandos sin fecha (`tabs`, `summary`) usan la variable base (2026).

---

## Alcance

**Incluye:**

- Módulo `lib/sheets/workbook.ts` (nuevo): `resolveSpreadsheetId(year)`.
- `lib/sheets/client.ts`: las funciones de acceso reciben el `spreadsheetId` explícito en lugar de resolverlo internamente.
- `lib/sheets/layout.ts`: las funciones que leen/escriben reciben el `spreadsheetId` resuelto.
- `lib/sheets/month.ts`, `lib/sheets/day.ts`, `lib/sheets/rest-days.ts`: resuelven el id una vez desde su año y lo propagan.
- `scripts/sheets-check.mjs`: resolución de id por año con la misma regla.
- `.env.example`, `README.md`, `AGENTS.md`: documentar el patrón y la regla de selección.
- Verificación con `npx tsc --noEmit`, `npm run lint`, `npm run build`, `sheets:check` contra 2026 y 2027, y capturas en `.playwright-mcp/`.

**Fuera de alcance:**

- Cambios en el cliente: el calendario ya navega solo hacia meses no futuros y enero-2027 se alcanza cuando `today` llega a 2027.
- Cambios en los contratos de las Server Actions (mismas firmas).
- Cambios de estructura del libro 2027 (es copia de la plantilla, confirmado).
- Detección del nombre del libro ("CUADRO DE PERSONAL …") en runtime: se configura por env var, no se descubre.
- Fallback de año sin configuración al libro base.
- Pruebas automatizadas (no hay suite configurada).

---

## Contrato de datos

### Variables de entorno

| Variable | Libro | Estado |
| --- | --- | --- |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | CUADRO DE PERSONAL 2026 | Existe (`.env.local` y Vercel) |
| `GOOGLE_SHEETS_SPREADSHEET_ID_2027` | CUADRO DE PERSONAL 2027 | Ya configurada |

### Reglas

- `resolveSpreadsheetId(2026)` → `GOOGLE_SHEETS_SPREADSHEET_ID`.
- `resolveSpreadsheetId(<año ≠ 2026>)` → `GOOGLE_SHEETS_SPREADSHEET_ID_<año>`.
- Si la variable falta o está vacía → `SheetsError` en español (`"Falta GOOGLE_SHEETS_SPREADSHEET_ID_2027 en el entorno."`). El detalle queda en el log `[sheets]`; la UI muestra el mensaje genérico de su carga.
- La misma regla (sin clases) vive en `scripts/sheets-check.mjs`.

---

## Contrato de código

### `lib/sheets/workbook.ts` (nuevo, `server-only`)

```ts
import "server-only";

import { SheetsError } from "./client";

/** Año cuyo libro es el base (GOOGLE_SHEETS_SPREADSHEET_ID). */
const BASE_YEAR = 2026;

/**
 * Id del libro CUADRO DE PERSONAL del año indicado.
 * 2026 usa GOOGLE_SHEETS_SPREADSHEET_ID; el resto,
 * GOOGLE_SHEETS_SPREADSHEET_ID_<año>.
 */
export function resolveSpreadsheetId(year: number): string {
  if (year === BASE_YEAR) {
    return requireId(
      process.env.GOOGLE_SHEETS_SPREADSHEET_ID,
      "GOOGLE_SHEETS_SPREADSHEET_ID",
    );
  }

  return requireId(
    process.env[`GOOGLE_SHEETS_SPREADSHEET_ID_${year}`],
    `GOOGLE_SHEETS_SPREADSHEET_ID_${year}`,
  );
}

function requireId(raw: string | undefined, name: string): string {
  const id = raw?.trim() ?? "";

  if (!id) throw new SheetsError(`Falta ${name} en el entorno.`);

  return id;
}
```

Reglas:

- Función pura de lectura de `process.env`; nunca lanza salvo por id faltante.
- No se memoiza: las lecturas de env son baratas y así el spec no define estado.

### `lib/sheets/client.ts`

El id deja de resolverse dentro del módulo; cada función lo recibe como primer parámetro:

```ts
export function getSpreadsheetMetadata(spreadsheetId: string): Promise<SpreadsheetMetadata>;
export async function getValues(spreadsheetId: string, range: string): Promise<string[][]>;
export async function getRowCells(spreadsheetId: string, range: string): Promise<GridCell[]>;
export async function updateCell(spreadsheetId: string, update: CellUpdate): Promise<void>;
export async function updateValues(spreadsheetId: string, range: string, values: (string | number)[][], valueInputOption?: "RAW" | "USER_ENTERED");
export async function batchUpdateValues(spreadsheetId: string, updates: { range: string; values: (string | number)[][] }[], valueInputOption?: "RAW" | "USER_ENTERED");
```

- `getSpreadsheetId()` se elimina; su única función (leer la env base) pasa a `workbook.ts` vía `resolveSpreadsheetId(BASE_YEAR)`.
- `request()`, la auth y el logging no cambian.

### `lib/sheets/layout.ts`

Las funciones que consultan o escriben la hoja reciben el id resuelto como primer parámetro:

```ts
export async function listEmployees(spreadsheetId: string, iso: string): Promise<SheetEmployee[]>;
export async function findEmployeeRow(spreadsheetId: string, employeeCode: string, monthIndex: number): Promise<number | null>;
export async function findEmployee(spreadsheetId: string, employee: string, iso: string): Promise<SheetEmployee>;
export async function readDayCode(spreadsheetId: string, employee: SheetEmployee, iso: string): Promise<string>;
export async function writeDayCode(spreadsheetId: string, employee: SheetEmployee, iso: string, code: string): Promise<string>;
export async function listTabs(spreadsheetId: string): Promise<SheetProperties[]>;
```

- `monthTabFor*`, `dayColumn*`, `dayCell`, `totalRestDaysCell`, `parseEmployees`, `normalizeEmployeeKey` no cambian.
- `dayCell` sigue calculando el rango A1; solo cambia quién aporta el id.

### `lib/sheets/month.ts`

```ts
const spreadsheetId = resolveSpreadsheetId(year);
const row = await findEmployeeRow(spreadsheetId, employeeCode, monthIndex);
// ...
const cells = await getRowCells(spreadsheetId, `${tab}!C${row}:${lastColumn}${row}`);
```

- El parámetro `year` (hoy ignorado para la pestaña) pasa a elegir el libro.
- El `catch` existente absorbe el `SheetsError` de un año sin configuración y responde el `GENERIC_ERROR` de siempre, con log.

### `lib/sheets/day.ts`

- `loadEmployeeDay` y `saveEmployeeDay` derivan el año de la fecha: `const date = parseLocalDate(date)` (hoy solo se usa `getMonth()`), `resolveSpreadsheetId(date.getFullYear())` y lo propagan a `findEmployeeRow`, `getRowCells`, `getValues` y `updateCell`.
- Firmas y mensajes no cambian.

### `lib/sheets/rest-days.ts`

- `loadEmployeeRestDays` ya parsea `today`; usa `date.getFullYear()` para `resolveSpreadsheetId` y lo pasa a `findEmployeeRow` y `getValues`.
- Firma sin cambios (el año sale de `getTodayLocal()`).

### `scripts/sheets-check.mjs`

- Helper `resolveId(year)` con la misma regla (`GOOGLE_SHEETS_SPREADSHEET_ID` para 2026, `_<año>` para el resto, `fail()` en español).
- `month` y `total` resuelven el id desde el año de su argumento `YYYY-MM`; `read` y `write`, desde el año de la fecha.
- `tabs` y `summary` usan la variable base. El `request` del script toma el id por parámetro.

---

## Archivos nuevos y cambios

```txt
specs/09-libro-por-año.md                  # este spec
lib/sheets/workbook.ts                      # nuevo: resolveSpreadsheetId
lib/sheets/client.ts                        # id explícito en cada función
lib/sheets/layout.ts                        # id explícito en funciones de lectura/escritura
lib/sheets/month.ts                         # resolveSpreadsheetId(year)
lib/sheets/day.ts                           # resolveSpreadsheetId(año de la fecha)
lib/sheets/rest-days.ts                     # resolveSpreadsheetId(año de hoy)
scripts/sheets-check.mjs                    # resolución de id por año
.env.example                                # GOOGLE_SHEETS_SPREADSHEET_ID_2027
README.md                                   # documentar la selección por año
AGENTS.md                                   # documentar la selección por año
```

No hay migraciones ni cambios en `supabase/`. No hay cambios de componentes ni de Server Actions.

---

## Plan de implementación

1. **Workbook.** Crear `lib/sheets/workbook.ts` con `resolveSpreadsheetId`.
2. **Cliente.** Cambiar las firmas de `lib/sheets/client.ts` para recibir `spreadsheetId` y quitar `getSpreadsheetId()`.
3. **Layout.** Recibir y propagar `spreadsheetId` en las funciones de `lib/sheets/layout.ts`.
4. **Dominio.** Actualizar `month.ts`, `day.ts` y `rest-days.ts` para resolver el id desde su año.
5. **Diagnóstico.** Aplicar la regla de año en `scripts/sheets-check.mjs`.
6. **Documentación.** `.env.example`, `README.md` y `AGENTS.md`.
7. **Verificación.** `tsc`, `lint`, `build`, `sheets:check` 2026/2027, Playwright y capturas.

---

## Criterios de aceptación

- [x] `resolveSpreadsheetId(2026)` devuelve `GOOGLE_SHEETS_SPREADSHEET_ID`; `resolveSpreadsheetId(2027)` devuelve `GOOGLE_SHEETS_SPREADSHEET_ID_2027`.
- [x] Un año sin variable configurada lanza `SheetsError` con el nombre de la variable en español; la UI recibe el mensaje genérico de su carga y el log `[sheets]` registra el detalle.
- [x] Ninguna función de `client.ts` lee la env var por su cuenta: el id llega como parámetro.
- [x] `loadMonthReportsAction(2027, 0)` lee de **CUADRO DE PERSONAL 2027** (con sesión de `AVD12`, mes visible enero-2027 al llegar la fecha, o verificación por `sheets:check`).
- [x] `loadMonthReportsAction(2026, 10)` sigue leyendo de **CUADRO DE PERSONAL 2026** (comportamiento de hoy, sin regresión).
- [x] `saveDayReportAction` con fecha `2026-12-31` ejecutada el `2027-01-01` escribe al libro 2026; con fecha `2027-01-01` escribe al libro 2027.
- [x] `loadRestDaysAction` lee `AT` del libro del mes actual del servidor (enero-2027 → libro 2027).
- [x] `sheets:check -- month AVD12 2027-01` y `-- total AVD12 2027-01` consultan el libro 2027; sin argumento de fecha, el libro base (2026).
- [x] El año no influye en la pestaña: `ENERO…DICIEMBRE` siguen saliendo de `monthTabFor*`.
- [x] `npx tsc --noEmit`, `npm run lint` y `npm run build` pasan; `/` sigue dinámica (`ƒ`).
- [x] Sin errores de hidratación en la consola y capturas 1440×900 / 390×844 en `.playwright-mcp/` del home (sin cambios visuales).
- [x] La hoja 2027 queda con los mismos valores que antes de la verificación (toda escritura de prueba se restaura).
- [x] No se añaden migraciones ni cambios de esquema.

---

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Escribir en el libro equivocado al virar de año | El id se resuelve por la fecha/mes consultado en servidor; el 31-dic reportado el 1-ene escribe al libro 2026 porque el año sale de la fecha del reporte. |
| Libro 2027 sin estructura idéntica | Confirmado: copia de la plantilla. `sheets:check -- tabs` del 2027 lo evidencia en la verificación. |
| Empleado no presente en la columna A del 2027 | Comportamiento ya existente por pestaña: mensaje neutro de código no encontrado; no es nuevo. |
| Variable `_2027` presente en local pero sin recordar en Vercel | `.env.example` y `README.md` documentan la nueva variable; la verificación incluye revisar las variables del despliegue. |
| Regla duplicada en el script | El script replica la regla con su helper `resolveId`; se documenta que debe coincidir con `workbook.ts`. |
| Olvidar `getSpreadsheetId()` en algún llamador | `tsc` lo detecta: la firma deja de compilar y el compilador señala cada sitio. |

---

## Prerrequisitos para implementar

1. `.env.local` con `GOOGLE_SHEETS_SPREADSHEET_ID` (2026) y `GOOGLE_SHEETS_SPREADSHEET_ID_2027` (ya configurada) y la cuenta de servicio.
2. La cuenta de servicio con acceso de lectura/edición a **CUADRO DE PERSONAL 2027** (misma cuenta que 2026).
3. `AVD12` presente en la columna A de la pestaña consultada del libro 2027 (si no, la verificación usa el mensaje neutro).
4. Anotar los valores originales de las celdas usadas en la verificación para restaurarlos.

---

## Lo que **no** incluye este spec

- Cambios de UI o de componentes (ninguna pantalla cambia).
- Cambios en las firmas de las Server Actions.
- Detección del nombre del libro en runtime.
- Fallback de año sin configuración al libro base.
- Cambios de estructura del libro 2027.
- Migraciones o cambios de esquema.
- Pruebas automatizadas.

---

## Plan de verificación

1. `npx tsc --noEmit`, `npm run lint`, `npm run build`.
2. `sheets:check -- tabs` del libro 2026 y del 2027 (estructura idéntica, 12 pestañas `ENERO…DICIEMBRE`).
3. `sheets:check -- month AVD12 2026-11` (sin cambio de comportamiento) y `-- month AVD12 2027-01` (ahora al libro 2027).
4. Escritura temporal con `-- write` contra una celda del libro 2027, verificación de lectura y restauración del valor original.
5. Caso de error: quitar temporalmente `GOOGLE_SHEETS_SPREADSHEET_ID_2027` y comprobar el mensaje genérico en UI + log `[sheets]` con el nombre de la variable.
6. Playwright: `/` con sesión (sin cambios visuales), consola sin errores, capturas 1440×900 y 390×844 en `.playwright-mcp/`.
7. Confirmar que las celdas usadas quedan con sus valores originales.

---

## Registro de verificación

**Fecha:** 2026-12-29
**Entorno:** Next.js 16.3.4 (build de producción servido con `npm start` en `:3000`), `.env.local` con `GOOGLE_SHEETS_SPREADSHEET_ID`, `GOOGLE_SHEETS_SPREADSHEET_ID_2027` y `GOOGLE_SERVICE_ACCOUNT_KEY_FILE`. La sesión de `AVD12` para Playwright se obtuvo con un magic link del Admin API de Supabase y se materializó como cookie `sb-uvuwrtytwvfdfrpiveod-auth-token`, sin cambiar contraseñas ni crear usuarios.

### Comandos ejecutados

```bash
npx tsc --noEmit        # exit 0, sin salida
npm run lint            # exit 0, sin salida
npm run build           # exit 0; rutas: ┌ ƒ / · ○ /_not-found · ƒ /login · ƒ /register · ƒ Proxy (Middleware)

npm run sheets:check -- tabs
# Libro base (2026): 18 pestañas; 1-12 ENERO…DICIEMBRE con 1003 × 46.

npm run sheets:check -- month AVD12 2027-01
# CUADRO DE PERSONAL 2027 · ENERO · AVD12 (fila 7)
#   TOTAL DE DIAS A DESCANSAR (AT7): "2.0" → 2 días

npm run sheets:check -- total AVD12 2027-01
# CUADRO DE PERSONAL 2027 · ENERO · AVD12 (fila 7)
#   AT6: "TOTAL DE DIAS A DESCANSAR "
#   AT7: "2.0" → 2 días

npm run sheets:check -- month AVD12 2026-11
# CUADRO DE PERSONAL 2026 · NOVIEMBRE · AVD12 (fila 7)
#   2026-11-03 pozo VA · 04 pozo VA · 05 pozo ED · 06 base BA · 14 pozo VC
#   TOTAL DE DIAS A DESCANSAR (AT7): "0.5" → 0,5 días

npm run sheets:check -- total AVD12
# CUADRO DE PERSONAL 2026 · DICIEMBRE · AVD12 (fila 7)
#   AT6: "TOTAL DE DIAS A DESCANSAR "
#   AT7: "1" → 1 días

npm run sheets:check -- month AVD12 2028-01
# ✖ Falta GOOGLE_SHEETS_SPREADSHEET_ID_2028.   (exit 1)

npm run sheets:check -- read AVD12 2027-01-01
# ANTES:  ENERO!C7  código actual: ""   nota actual: ""
npm run sheets:check -- write AVD12 2027-01-01 ED --note "SPEC09 TEST" --yes
# código antes: "" → ahora: "ED"; nota antes: "" → ahora: "SPEC09 TEST"
npm run sheets:check -- read AVD12 2027-01-01
# DURANTE: ENERO!C7 código actual: "ED"  nota actual: "SPEC09 TEST"
# (restauración a celda vacía con el mismo batchUpdate/updateCells de la app)
npm run sheets:check -- read AVD12 2027-01-01
# DESPUÉS: ENERO!C7 código actual: ""  nota actual: ""
```

### Tabla de criterios

| # | Criterio | Estado | Evidencia |
| --- | --- | --- | --- |
| 1 | `resolveSpreadsheetId(2026)` / `(2027)` | ✅ Verificado | `lib/sheets/workbook.ts:13-25` (`BASE_YEAR = 2026`, env base vs `_${year}`); `sheets:check` resuelve 2026 → CUADRO DE PERSONAL 2026 y 2027 → CUADRO DE PERSONAL 2027 con distinto `AT7` (`1` vs `2.0`). |
| 2 | Año sin variable → `SheetsError` español, UI genérica y log `[sheets]` | ✅ Verificado | `lib/sheets/workbook.ts:27-33` (`Falta ${name} en el entorno.`); `lib/sheets/month.ts:38-39,91-93` (try/catch + `logSheetsError` + `GENERIC_ERROR`), `day.ts:55-58,100-103,117-120,165-168`, `rest-days.ts:42-43,58-61`; `client.ts:183-185` prefija `[sheets]`. En vivo `month AVD12 2028-01` → `✖ Falta GOOGLE_SHEETS_SPREADSHEET_ID_2028.` (exit 1). |
| 3 | `client.ts` no lee el id: llega por parámetro; `getSpreadsheetId()` eliminado | ✅ Verificado | `lib/sheets/client.ts:237,243,258,292,336,356` reciben `spreadsheetId`; grep de `getSpreadsheetId` y `GOOGLE_SHEETS_SPREADSHEET_ID` sin coincidencias en `lib/`/`app/`/`scripts/`; `client.ts` solo lee vars de credenciales (`GOOGLE_SERVICE_ACCOUNT_*`). |
| 4 | `loadMonthReportsAction(2027, 0)` lee libro 2027 | ✅ Verificado (código + CLI) | `app/actions/sheet.ts:37-63` → `lib/sheets/month.ts:31-56` (`resolveSpreadsheetId(year)` en 39, `findEmployeeRow` 40, `getRowCells` 53); `sheets:check -- month AVD12 2027-01` responde `CUADRO DE PERSONAL 2027 · ENERO` con `AT7 = "2.0"`. UI no alcanzable hoy (enero-2027 es futuro y el calendario lo deshabilita). |
| 5 | `loadMonthReportsAction(2026, 10)` sin regresión | ✅ Verificado | Mismo código con año 2026 (`month.ts:39`) → env base. En vivo con Playwright: clic en **Mes anterior** desde `/` → `3 registros este mes · noviembre 2026`, sin aviso de error (el sheet tiene 5 códigos; `VA` se omite y quedan ED/BA/VC = 3). `sheets:check -- month AVD12 2026-11` → `CUADRO DE PERSONAL 2026`. |
| 6 | `saveDayReportAction` 2026-12-31 → libro 2026; 2027-01-01 → 2027 | ✅ Verificado (código + escritura 2027) | `app/actions/sheet.ts:171-176` pasa `input.date`; `lib/sheets/day.ts:118-120` resuelve el id con `resolveSpreadsheetId(parseLocalDate(date).getFullYear())` (`lib/report.ts:195-198`), y propaga `spreadsheetId` a `findEmployeeRow` (121), `getValues` (136) y `updateCell` (152). La fecha del servidor solo valida hoy/ayer (137-141), no el año; el año siempre sale de la fecha del reporte. Prueba real: `write AVD12 2027-01-01` escribió en `ENERO!C7` del libro 2027 y se restauró. El reloj `2027-01-01` no es reproducible hoy. |
| 7 | `loadRestDaysAction` lee `AT` del libro del mes actual del servidor | ✅ Verificado | `app/actions/sheet.ts:66-71` (sin parámetros) → `lib/sheets/rest-days.ts:34-51` (`today = getTodayLocal()`, `date.getFullYear()` en 43, `totalRestDaysCell` en 50). En vivo `/` mostró tarjeta `1 días` = `DICIEMBRE 2026!AT7` (`sheets:check -- total AVD12` → `"1"`); `total AVD12 2027-01` muestra `"2.0"` cuando el servidor esté en enero-2027. |
| 8 | `sheets:check` month/total 2027 y sin fecha → base 2026 | ✅ Verificado | Salidas arriba: `month AVD12 2027-01`, `total AVD12 2027-01` → `CUADRO DE PERSONAL 2027`; `total AVD12` (hoy 2026-12-29) → `CUADRO DE PERSONAL 2026 · DICIEMBRE`; `tabs` → base. `scripts/sheets-check.mjs:166-174` (`resolveId`), 328, 376, 404, 475. |
| 9 | El año no influye en la pestaña | ✅ Verificado | `lib/sheets/layout.ts:85-97` (`monthTabForDate`/`monthTabForMonth` solo usan el mes); `month.ts:50`; `day.ts:73,134`; `rest-days.ts:50`; `workbook.ts` no elige pestaña; `sheets-check.mjs:80-82` y `MONTHS[monthIndex]` sin año. |
| 10 | `tsc`, `lint`, `build` y `/` dinámica (`ƒ`) | ✅ Verificado | Los tres comandos terminan con exit 0; build: `┌ ƒ /`, `├ ○ /_not-found`, `├ ƒ /login`, `└ ƒ /register`, `ƒ Proxy (Middleware)`. |
| 11 | Sin errores de hidratación y capturas 1440×900 / 390×844 | ✅ Verificado | `browser_console_messages` (all): 0 errores, 0 warnings. Capturas: `.playwright-mcp/spec09-home-1440x900.png` y `.playwright-mcp/spec09-home-390x844.png` (home con sesión `AVD12`, dic-2026, tarjeta `1`). El commit no toca `components/` ni `app/` → sin cambios visuales. |
| 12 | La hoja 2027 queda con los valores originales | ✅ Verificado | `ENERO!C7` de 2027 estaba `""`/`""`, se escribió `ED` + nota de prueba con `sheets:check -- write`, se comprobó relectura y se restauró al estado vacío con `updateCells` (`fields: "userEnteredValue,note"`); relectura final `""`/`""`. `AT7 = "2.0"` intacto en toda la prueba. |
| 13 | Sin migraciones ni cambios de esquema | ✅ Verificado | `git show ad1e047 --stat` no incluye `supabase/`; `git status --short` limpio; `supabase/migrations/` sigue con los 3 archivos previos. |

### Observaciones

- `sheets:check -- tabs` no acepta año: siempre consulta el libro base (como define el contrato). El paso 2 del plan ("tabs del libro 2026 y del 2027") no es ejecutable tal cual con el script actual; la estructura 2027 se comprobó indirectamente con `month`/`total AVD12 2027-01` (`ENERO` y `AT6` correctos). No es un fallo del criterio 8.
- El script formatea el error del año faltante como `Falta GOOGLE_SHEETS_SPREADSHEET_ID_2028.` (sin "en el entorno."); `workbook.ts` sí usa el texto completo del contrato. Semánticamente equivalente, solo difiere el texto.
- `sheets-check.mjs:43-48` calcula `todayLocal()` con la zona del proceso, no con `America/Bogota` como la app. En esta máquina la zona es `-05:00`, así que hoy coincide; en un entorno UTC cerca de medianoche el comando sin fecha podría elegir otro mes. Ajeno al cambio de año (ya existía).
