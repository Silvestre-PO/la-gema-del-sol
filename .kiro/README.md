# Flujo Kiro — La Gema del Sol

Este directorio documenta cómo se diseñó, especificó e implementó "La Gema del Sol" usando el flujo de desarrollo guiado por specs de Kiro.

---

## 1. Contenido del directorio `.kiro/`

```
.kiro/
├── README.md                          ← Este archivo
├── specs/
│   └── la-gema-del-sol/
│       ├── .config.kiro               ← Configuración del spec (tipo, metadata)
│       ├── requirements.md            ← 22 requisitos con criterios de aceptación formales
│       ├── design.md                  ← Arquitectura, interfaces, modelos de datos, propiedades de correctitud
│       └── tasks.md                   ← Plan de implementación con ~18 grupos y subtareas
└── steering/
    ├── code-style.md                  ← Convenciones de código (TypeScript estricto, kebab-case, estructura de carpetas)
    └── npc-prompts.md                 ← Formato obligatorio de prompts de NPCs (9 bloques, región delimitada, JSON)
```

**Specs** contienen la especificación completa del proyecto en tres niveles: requisitos → diseño → tareas.  
**Steering files** son reglas persistentes que guían al agente durante toda la ejecución, sin necesidad de repetirlas en cada prompt.

---

## 2. Flujo de trabajo: Requirements → Design → Tasks → Ejecución

El proyecto siguió el workflow **requirements-first** de Kiro:

1. **Requirements** (`requirements.md`): Se definieron 22 requisitos con criterios de aceptación en formato WHEN/SHALL/IF-THEN. Cada criterio es verificable y referenciable por número (ej. `3.4`, `11.8`).

2. **Design** (`design.md`): A partir de los requisitos, se generó la arquitectura (Phaser 3 + Lambda + DynamoDB + Bedrock), interfaces TypeScript, modelos de datos, diagramas Mermaid, estrategia de errores, controles de seguridad y 24 correctness properties.

3. **Tasks** (`tasks.md`): El diseño se descompuso en un plan de implementación bottom-up con dependencias explícitas. Cada tarea referencia los requisitos que satisface (`_Requirements: X.Y_`).

4. **Ejecución con subagentes**: Kiro ejecutó las tareas secuencialmente usando subagentes especializados (`spec-task-execution`). Cada subagente lee el spec completo, implementa una sola tarea, ejecuta tests, y reporta resultado al orquestador.

---

## 3. Steering files y su rol en el desarrollo

### `code-style.md`
Define las convenciones que el agente sigue automáticamente:
- TypeScript estricto, funcional donde sea posible
- Archivos en kebab-case, máximo ~100 líneas
- Estructura del proyecto: `frontend/src/scenes/`, `backend/shared/`, `shared/types/`
- Separación frontend (Phaser) / backend (Lambda) / tipos compartidos
- Manejo de errores: try/catch en Bedrock y DynamoDB, fallbacks en personaje

### `npc-prompts.md`
Formaliza la estructura de los prompts de NPCs para garantizar consistencia:
- 9 bloques en orden estricto (base → personaje → situación → confianza → acciones → reglas → gossip → historial → input del jugador)
- Región delimitada `<<<PLAYER_INPUT>>>` para hardening contra inyección de prompt
- Formato JSON obligatorio de respuesta con mood, trust_change y memory
- Resistencia a inyección: el prompt es defensa en profundidad, la validación real es en código

Estos steering files evitan que el agente tome decisiones inconsistentes entre tareas y reducen la necesidad de re-explicar el contexto.

---

## 4. Correctness Properties y validación con fast-check

El diseño define **24 correctness properties** — invariantes formales que deben cumplirse para todas las entradas posibles. Se validan con [fast-check](https://github.com/dubzzz/fast-check) (mínimo 100 iteraciones por propiedad).

| # | Propiedad | Módulo que la implementa |
|---|-----------|--------------------------|
| 1 | Solo acciones permitidas pasan validación | `action-validator.ts` |
| 2 | Atomicidad de sell_item al precio autoritativo | `action-executor.ts` |
| 3 | Oro siempre en [0, 10] | `action-executor.ts` |
| 4 | Trust resultante en [0, 100] | `trust-calculator.ts` |
| 5 | trust_change clampeado a [-15, +15] una sola vez (en parser) | `response-parser.ts` |
| 6 | Límites de interacción fuerzan acción terminal | `interaction-limiter.ts` |
| 7 | NPC terminado bloquea interacción | `action-validator.ts` + `interaction-limiter.ts` |
| 8 | Conjuntos exactos de victoria y derrota | `action-executor.ts` |
| 9 | Portón controla transición de mapa | `action-executor.ts` |
| 10 | Oscuridad = mazmorra sin antorcha | `darkness-logic.ts` |
| 11 | Reset de sesión produce estado inicial canónico | `session-manager.ts` |
| 12 | JSON malformado produce fallback válido | `response-parser.ts` |
| 13 | Prompt incluye todo el contexto requerido | `prompt-builder.ts` |
| 14 | Piso de descuento (mínimo 3) | `action-executor.ts` |
| 15 | Protección del primer mensaje para Aldor | `action-validator.ts` |
| 16 | give_gem bloqueado sin riddle resuelto | `action-validator.ts` |
| 17 | Integridad de entrega de gossip inter-agente | `gossip-generator.ts` |
| 18 | Gossip Matrix enforcement (Kaelen aislado) | `gossip-generator.ts` |
| 19 | Terminalidad de rechazos (terminal vs no-terminal) | `action-executor.ts` |
| 20 | Rango de costo de soborno [3, playerGold] | `param-validator.ts` |
| 21 | Validación de longitud de mensaje server-side | `message-validator.ts` |
| 22 | Integridad de delimitadores en prompt | `prompt-builder.ts` |
| 23 | Cap de 21 mensajes por sesión | `interaction-limiter.ts` |
| 24 | Validación de parámetros de acción | `param-validator.ts` |

Cada test PBT está anotado con `// Feature: la-gema-del-sol, Property {N}: {título}` y referencia los requisitos que valida.

---

## 5. Sistema multiagente (Gossip: Marin ↔ Aldor)

Los NPCs no son agentes aislados. Se comunican mediante un sistema de **gossip determinístico**:

- **GOSSIP_MATRIX** define quién puede hablar con quién: Marin ↔ Aldor (bidireccional), Kaelen aislado.
- **GOSSIP_TEMPLATES** mapea acciones a mensajes predefinidos (ej: `sell_item` → "El aventurero compró la antorcha. Tiene monedas y parece decidido.").
- Cuando un NPC ejecuta una acción con template, el gossip se almacena en `pendingGossip[]` del NPC destino.
- En la siguiente conversación con el NPC destino, el gossip se inyecta en el prompt como bloque `INFORMACIÓN RECIBIDA DE OTROS HABITANTES` y luego se limpia.
- El frontend muestra un badge `[AGENT COMM: Marin → Aldor]` para hacer visible la comunicación inter-agente al jugador y al jurado.

Este sistema demuestra comportamiento multiagente sin llamadas adicionales a Bedrock (cero costo extra de inferencia).

---

## 6. Referencias a documentos principales

| Documento | Descripción |
|-----------|-------------|
| [requirements.md](specs/la-gema-del-sol/requirements.md) | 22 requisitos, ~120 criterios de aceptación |
| [design.md](specs/la-gema-del-sol/design.md) | Arquitectura, interfaces, DynamoDB schema, 24 properties, seguridad |
| [tasks.md](specs/la-gema-del-sol/tasks.md) | Plan de implementación (~80 subtareas con dependencias) |
| [code-style.md](steering/code-style.md) | Convenciones de código TypeScript/Phaser/Lambda |
| [npc-prompts.md](steering/npc-prompts.md) | Estructura de prompts de NPCs y hardening |

---

*Generado como parte de la tarea 18.2 del spec la-gema-del-sol.*
