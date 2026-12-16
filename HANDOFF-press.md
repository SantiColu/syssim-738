# HANDOFF — Presurización de cabina (FCOM 2.40 y TP6)

Checkpoints del trabajo sobre la presurización. Si la sesión se corta, retomar desde el último checkpoint.

## Alcance acordado con el usuario (16/12/2026)

- Modelo común para los dos aviones. **ORIGINAL** es el 737 de serie y **REDISEÑO** (variante `tp5`, la misma
  pestaña que el combustible del TP5) usa el diseño del TP6. No se agregó una variante nueva.
- Altitud del avión continua: sube y baja según la fase elegida. Así la cabina tiene dinámica y existen la tasa,
  CABIN RATE y la inhibición por altura.
- Sin audio: la bocina y la voz se representan en forma visual, como la campana de fuego.
- Trabajo local en master. No commitear hasta que lo diga el usuario. Builds de Next mínimos.

## Modelo (`simulation/pressurization/`)

- `cabin-air.ts`: física de `TP6/scripts/area_outflow.m`.
  - Cabina isotérmica de 330 m³ a 24 °C y atmósfera ISA.
  - Orificio compresible con flujo bloqueado.
  - Euler implícito con bisección, estable aun con la válvula abierta en tierra.
- `pressurization.ts`: reducer puro con el avión, el programa de cabina, los controladores, la outflow, los
  alivios y las alarmas.
  - Tick con pasos de 0,5 s o menos.
  - El motor manual de la outflow corre en tiempo real (`realSeconds`), para que se pueda manejar en MAN a
    cualquier escala de tiempo.
- `pressurization-context.tsx`: provider entre `PneumaticProvider` y `MasterCautionProvider`.
  - Toma el caudal de los packs: NORMAL 0,5 kg/s y HIGH 0,81 kg/s por pack.
  - Sincroniza la fase y la variante durante el render.
  - Tick de 200 ms, con escala FLIGHT ×1/×10/×60.
- `outflow-valve.ts` queda sólo para el motor manual. Se eliminó `outflow-valve-store.ts`.

## Valores (TP6, salvo que se indique)

| | ORIGINAL (737) | REDISEÑO (TP6) |
|---|---|---|
| ΔP de crucero | 7,45 / 7,80 / 8,35 psi según FLT ALT (FCOM 2.40.5) | 8,32 psi único |
| AUTO FAIL | Falla de equipo, ΔP > 8,75, tasa > 2 000 ft/min, cabina > 15 800 ft | Sólo falla de equipo |
| DIFF PRESS / CABIN RATE | No existen | > 8,75 psi / > 1 000 ft/min durante 10 s |
| Aviso de 10 000 ft | Bocina intermitente y luz roja | Voz «CABIN ALTITUDE» y luz roja |
| Inhibición por fase | No | TAKEOFF y CLIMB hasta 1 500 ft o 2 min; APPROACH bajo 800 ft y LANDING |
| Presostatos que cierran la outflow | No | Cabina > 14 500 ft, en cualquier modo |
| Alivios positivos y negativo | A popa (esquema FCOM) | Bajo la trompa: 4,0, 4,5 y 5,6 m de la nariz (CAD) |

- Comunes a los dos aviones:
  - alivios: abren con 8,95 psi y quedan abiertos del todo con 9,10 psi (2 × 107 cm²);
  - alivio negativo: 1,0 psi (151 cm²);
  - outflow: C·A 833 cm²;
  - fuga estructural: 10 % de 0,81 kg/s en FL410;
  - PASS OXY ON a 14 000 ft.
- Programa de cabina (TP6 2.3):
  - en tierra, la válvula va abierta;
  - prepresurización y aterrizaje con 0,1 psi;
  - el ascenso es proporcional hasta la cabina de crucero de FLT ALT, y el descenso, proporcional hasta LAND ALT;
  - con OFF SCHED, la cabina vuelve a la elevación de despegue;
  - límites de 500 ft/min de ascenso y 300 ft/min de descenso.
- Vuelo:
  - aeropuertos al nivel del mar;
  - ascenso a 1 800 ft/min hasta CRZ ALT, que se carga en AIRCRAFT STATE aparte de FLT ALT;
  - descenso a 1 500 ft/min hasta 4 000 ft y aproximación a 800 ft/min.

## Decisiones tomadas sin consultar (para revisión)

- **Caudal de los packs**: 0,5 kg/s en NORMAL y 0,81 kg/s en HIGH. Con dos packs se supera el mínimo de FAR
  25.831, y uno solo en HIGH lo cumple ("cada uno basta solo").
- **AUTO FAIL**:
  - en AUTO, se enciende con la falla del controlador de AUTO (aunque el otro tome el control) o del motor
    automático, o con la outflow trabada;
  - en ALTN, con la falla del controlador de ALTN;
  - en MAN no se enciende.
  - En el 737, sus disparos por ΔP, tasa y altitud no transfieren el control a ALTN y tampoco actúan en MAN.
  - Con esto, el caso Ryanair en MAN llega al alivio sin aviso en el original y da DIFF PRESS en el rediseño.
- **Alternancia**: los controladores se intercambian en cada toma de contacto.
- **OFF SCHED DESCENT**: se enciende en DESCENT o APPROACH sin haber llegado a FLT ALT − 500 ft. Se apaga al
  aterrizar o si el avión vuelve a FLT ALT.
- **Inhibición**:
  - una precaución que aparece durante la ventana queda guardada y se muestra al terminar, aunque ya no esté
    activa;
  - se borra con MASTER CAUTION;
  - la carrera de 80 kt se toma como la fase TAKEOFF completa, y la de aterrizaje, como LANDING completa.
- **PASS OXY ON**: queda encendida hasta que se rearma desde AIRCRAFT STATE (RESET PASS OXY), con la cabina por
  debajo de 14 000 ft.
- **Fallas** (clic en la capa PRESS o en FAILURES › PRESSURIZATION):
  - CPC 1 y CPC 2;
  - motor automático (A) de la outflow;
  - outflow trabada (clic en la válvula);
  - fuga en la puerta L2, que alterna entre chica (60 cm², sello) y grande (0,1 m², ventana).
- **Fuga chica**: en FL350, el rediseño da CABIN RATE en unos 30 s y CABIN ALTITUDE en unos 6,5 min; la cabina
  se estabiliza cerca de 11 200 ft. En el original no hay aviso hasta los 10 000 ft.
- **Fases saltadas**: si se elige una fase lejana, el avión vuela hasta su altitud con las tasas normales. Por
  ejemplo, de CRUISE a TAXI IN baja a 1 500 ft/min.
- **VALVE TRAVEL** (ajustes): ya no afecta a la outflow, cuyo movimiento es parte del control de presión.
- **Ubicación en el cockpit**:
  - TAKEOFF CONFIG / CABIN ALTITUDE va en el hueco bajo el reloj de cada piloto. TAKEOFF CONFIG queda apagada,
    porque no está modelada.
  - El panel de oxígeno (sólo PASS OXY ON) va en el hueco `svg_35` del overhead trasero.
- **Capa PRESS**:
  - los controladores y los sensores de alarma van en el E/E bay;
  - la bocina o la voz, en la cabina de vuelo;
  - las máscaras, a lo largo de la cabina.

## Checkpoints

- [x] 1. Física y reducer con tests (`pressurization.test.ts`): vuelo normal (6 000 ft y 8,32 psi en FL350,
  ascenso de cabina bajo 500 ft/min), fallas de controladores, Ryanair en MAN, fugas, OFF SCHED e inhibición.
- [x] 2. Provider, master caution (AIR COND / OVERHEAD), fallas activas y variante (descripción).
- [x] 3. Paneles:
  - presurización: FLT ALT y LAND ALT en el modelo, luces reales y seis luces en el rediseño;
  - altitud de cabina: agujas y ALT HORN CUTOUT;
  - nuevos: CABIN ALTITUDE y oxígeno.
- [x] 4. Capa PRESS, sección PRESSURIZATION de AIRCRAFT STATE y altitud real en el perfil de vuelo.
- [x] 5. Verificación en el navegador:
  - ascenso con las agujas;
  - CPC 1 fallado: AUTO FAIL y ALTN;
  - los dos fallados, MAN y outflow cerrada: DIFF PRESS, MASTER CAUTION y AIR COND, con alivio al 21 % y
    8,98 psi;
  - fuga grande: CABIN ALTITUDE, voz, PASS OXY ON y máscaras.
- [ ] 6. Revisión del usuario.
