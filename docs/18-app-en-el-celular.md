# 18. CuentaClara en el celular: instalarla, anotar rápido y fijos de cada mes

> 02/12/2026. De las 7 cuentas publicadas, solo 2 habían anotado algo. Esta fase busca que anotar un gasto sea tan fácil que no dé pereza: la app se instala en el celular, un botón **+** abre un registro de segundos y los gastos o ingresos que se repiten se anotan solos cada mes.

## Qué cambia para quien usa la app

| Función | Dónde | Qué hace |
|---|---|---|
| **Instalar la app** | Aviso en el Dashboard (solo en el celular) y tarjeta **«CuentaClara en tu celular»** en Configuración | CuentaClara queda con su ícono en la pantalla de inicio y abre como una app, sin barra del navegador. Gratis y sin Play Store. En Chrome/Edge con Android sale el botón **Instalar**; en iPhone, los pasos de Safari (Compartir → «Agregar a inicio») |
| **Accesos directos del ícono** | Android: dejar presionado el ícono instalado | «Anotar un gasto» y «Anotar un ingreso» abren el registro rápido directamente |
| **Sin conexión** | Al abrir la app instalada sin internet | En vez del error del navegador, una página «Sin conexión a internet» con el botón «Volver a intentar» |
| **Botón +** | Celular: botón redondo abajo a la derecha, en todas las pantallas. Computador: botón **Anotar** arriba del menú | Abre el registro rápido |
| **Registro rápido** | El botón + | Valor, un toque en la categoría y **Guardar**. Lo demás ya viene puesto (fecha de hoy, IVA, retención, deducible) y se puede cambiar. «Más opciones» pasa lo escrito al formulario completo |
| **Se repite cada mes** | Casilla en el registro rápido y en el formulario completo (solo al crear, con fecha de este mes o de uno que viene) | Guarda el movimiento y crea un **fijo** que lo anota solo cada mes, el mismo día |
| **Fijos de cada mes** | Movimientos → botón **Fijos** (`#/fijos`) | Lista de fijos con su próxima fecha y el total de gastos e ingresos fijos al mes. **Nuevo fijo**, **Editar** y **Quitar** |
| Etiqueta **Fijo** | Movimientos | Marca los movimientos que anotó un fijo. Se editan y se eliminan como cualquier otro |

## Registro rápido

```
[ Gasto | Ingreso ]
¿Cuánto pagaste?        $ 45.000
Categoría               (Transporte y viáticos) (Arriendo) (Software…) …   ← las más usadas primero
¿En qué? (opcional)     Taxi al aeropuerto      [Taxi] [Bus]               ← conceptos usados antes
¿Cuándo?                [ Hoy | Ayer | Otro día ]
IVA incluido            [ 19 % | 5 % | Sin IVA ]       (y retención, en los ingresos)
Base $ 37.815 + IVA $ 7.185
☐ Se repite cada mes
[ Más opciones ]  [ Guardar gasto ]
```

Reglas:

- **Gasto:** se escribe lo que se pagó, **con el IVA incluido**. La app separa la base y el IVA. Con el IVA del 19 %, a veces base + IVA queda a 1 centavo del valor escrito por el redondeo; en pesos colombianos no se ve porque se muestran sin decimales.
- **Ingreso:** se escribe el valor del servicio **sin IVA** (lo que se cobra antes de IVA y retención). Abajo se ve cuánto pagan después de IVA y retención.
- **Quien no es responsable de IVA** (Configuración) no ve el IVA: sus gastos se guardan por el total y sus ingresos sin IVA.
- **Categoría:** sale preseleccionada la más usada, pero solo si la persona ya anotó alguna de ese tipo. A alguien nuevo no se le preselecciona ninguna, para que nadie anote un almuerzo como «Seguridad social (salud y pensión)» por no mirar (esa categoría cuenta distinto en la renta).
- **Lo que viene puesto:** cada categoría recuerda el IVA, la retención y el deducible de la última vez. Sin historial: los valores de Configuración (la seguridad social, sin IVA).
- **Concepto vacío:** se guarda con el nombre de la categoría.

## Fijos de cada mes

| Regla | Detalle |
|---|---|
| Cuándo se anotan | El día elegido de cada mes. Si el mes es más corto (día 31 en febrero), el último día del mes |
| Sin tareas programadas | Cada vez que la persona usa la app, se anotan los que ya tocaban hasta hoy. Si pasa tres meses sin entrar, al volver se anotan los tres. Como mucho los últimos **24 meses** |
| Nunca dos veces | Un fijo anota un solo movimiento por mes, aunque se hagan muchas peticiones el mismo día |
| Borrar un mes | Si un mes no se pagó, se elimina ese movimiento en Movimientos y **no se vuelve a anotar** |
| Editar | Cambia solo los meses que faltan. Lo ya anotado no cambia |
| Quitar | Deja de anotarse. Los movimientos ya anotados se quedan (sin la etiqueta Fijo) |
| Al crear uno cuyo día ya pasó | Casilla «Anotar también el de este mes» (marcada). Desmárcala si ya lo anotaste a mano |
| «Se repite cada mes» | El movimiento guardado cuenta como el de su mes; el fijo sigue desde el mes siguiente. No se puede con un movimiento de un mes que ya pasó |
| Plan Contador | Cuando el contador abre a un cliente, también se anotan los fijos que ya tocaban, aunque el cliente no haya entrado |

## Cómo está hecho

**Instalable (PWA).** [`web/public/manifest.webmanifest`](../web/public/manifest.webmanifest) da el nombre, los íconos (hechos con `LOGOS/logo-perfil-oscuro.png`: 192, 512, 180 para iPhone y 96 para los accesos directos) y los accesos directos `#/dashboard?anotar=gasto|ingreso`. [`web/public/sw.js`](../web/public/sw.js) es un service worker mínimo: **no guarda datos ni la app en el dispositivo**, todo se sigue pidiendo al servidor (siempre la versión publicada y los números al día). Solo guarda [`offline.html`](../web/public/offline.html) para mostrarla sin internet. La CSP pasa de `worker-src 'none'` a `worker-src 'self'` (solo service workers de este mismo servidor). [`web/src/lib/pwa.ts`](../web/src/lib/pwa.ts) registra el service worker (solo con la app compilada) y guarda la invitación del navegador para el botón **Instalar**.

**Fijos.** Tabla `recurring` y columnas `movements.recurring_id` / `recurring_month` ([`server/migrations/011_fijos.sql`](../server/migrations/011_fijos.sql)); un índice único impide dos movimientos del mismo fijo en el mismo mes. La lógica está en [`server/recurring.js`](../server/recurring.js) y se ejecuta antes de cada petición con sesión ([`server/app.js`](../server/app.js)) y cuando el contador lee a un cliente ([`server/routes/accountant.js`](../server/routes/accountant.js)). Si falla, se registra en el log y la app sigue funcionando.

**API nueva:**

| Método y ruta | Para qué |
|---|---|
| `GET /api/recurring` | Fijos de la persona con `next_date` e importes, y `monthly` (total de gastos e ingresos fijos al mes) |
| `POST /api/recurring` | Crear. Campos de un movimiento sin fecha, más `day` (1–31) e `include_current` (por defecto `true`). Responde `generated`: cuántos anotó ya |
| `PUT /api/recurring/:id` | Editar (los meses que faltan) |
| `DELETE /api/recurring/:id` | Quitar (lo anotado se queda) |
| `POST /api/movements` + `repeat_monthly: true` | Guardar el movimiento y crear su fijo en una sola transacción |
| `GET /api/movement-hints` | Registro rápido: categorías ordenadas por uso, IVA/retención/deducible de la última vez y hasta 4 conceptos recientes por categoría |

## Archivos

| Archivo | Cambio |
|---|---|
| `web/public/manifest.webmanifest`, `sw.js`, `offline.html`, `icons/` | Nuevos: app instalable |
| `web/index.html` | Enlaces al manifiesto y al ícono de iPhone |
| `server/app.js` | CSP `worker-src 'self'`; rutas de fijos; anota los fijos antes de cada petición |
| `server/migrations/011_fijos.sql`, `server/recurring.js`, `server/routes/recurring.js` | Nuevos: fijos de cada mes |
| `server/routes/movements.js` | `repeat_monthly`, `recurring_id` en cada movimiento, `GET /api/movement-hints` |
| `server/routes/accountant.js` | Anota los fijos del cliente antes de que el contador lo lea |
| `web/src/lib/pwa.ts`, `web/src/components/install.tsx` | Nuevos: instalar la app |
| `web/src/components/quick-add.tsx`, `web/src/lib/amounts.ts` | Nuevos: registro rápido |
| `web/src/pages/fixed.tsx` | Nuevo: pantalla Fijos de cada mes |
| `web/src/components/app-shell.tsx` | Botón + (celular), botón Anotar (computador), accesos directos `?anotar=` |
| `web/src/components/movement-dialog.tsx` | Recibe lo escrito en el registro rápido; casilla «Se repite cada mes» |
| `web/src/lib/use-load.ts` | `notifyDataChanged()`: las pantallas abiertas se actualizan solas al anotar desde el botón + |
| `web/src/pages/movements.tsx`, `dashboard.tsx`, `settings.tsx`, `App.tsx` | Botón Fijos y etiqueta Fijo; aviso y tarjeta de instalar; ruta `#/fijos` |
| `tests/fijos.test.js` | 15 pruebas nuevas |

## Pruebas

`tests/fijos.test.js` comprueba con el reloj del servidor movido a mano: el día que toca y el último día de los meses cortos; que nunca se anota dos veces; que se pone al día tras meses sin entrar (máximo 24); «anotar también el de este mes»; que un mes borrado no vuelve; editar y quitar; `repeat_monthly` (y que no vale con meses pasados); validación; que cada persona solo ve sus fijos; que el contador ve los fijos del cliente al día; las ayudas del registro rápido; el paso de «valor con IVA incluido» a base; y que el manifiesto, los íconos (de verdad miden lo que dicen), el service worker y la página sin conexión se sirven bien y con su CSP.

En total, `npm test` pasa **214 pruebas**. También se probó en el navegador, en tamaño celular y computador: instalar (aviso y tarjeta), service worker activo, botón +, registro rápido, «Se repite cada mes», pantalla Fijos, «Más opciones», acceso directo `?anotar=gasto` y la página sin conexión.

## Lo que no hace (todavía)

- **No funciona sin internet:** sin conexión solo muestra el aviso. Anotar sin señal y enviar después sería otra fase.
- **No envía notificaciones al celular** («hoy toca pagar el arriendo»).
- En **iPhone** no hay botón Instalar: Apple no lo permite; se instala desde Safari con Compartir → «Agregar a inicio». Los accesos directos del ícono son solo de Android.

## Publicarlo

Para que llegue a https://micuentaclara.up.railway.app hay que subir los cambios a GitHub: Railway publica solo la nueva versión y la migración `011_fijos.sql` se aplica sola al arrancar (no toca ningún dato existente). Instalar la app necesita HTTPS, que Railway ya tiene.
