# Convenciones de Código

## Lenguaje y Stack
- Lenguaje: TypeScript estricto (strict: true en tsconfig)
- Framework frontend: Phaser 3
- Build: Vite
- Backend: AWS Lambda (Node.js 20.x runtime)
- Base de datos: DynamoDB (single-table design)

## Estilo de Código
- Estilo: funcional cuando sea posible, clases para scenes de Phaser
- Nombres de archivos: kebab-case (ej: `game-state.ts`, `handle-message.ts`)
- Nombres de clases: PascalCase (ej: `DungeonScene`, `DialogPanel`)
- Nombres de funciones: camelCase (ej: `handleMessage`, `validateAction`)
- Nombres de interfaces: PascalCase con prefijo I solo si hay conflicto con clase (ej: `GameState`, no `IGameState`)
- Nombres de tipos: PascalCase (ej: `NpcAction`, `TrustChange`)
- Enums: PascalCase con valores UPPER_SNAKE_CASE

## Estructura
- Máximo 100 líneas por archivo cuando sea práctico
- Un export principal por archivo
- Imports agrupados: externos primero, luego internos, separados por línea vacía
- Comentarios solo cuando el código no es obvio
- No usar `any` — preferir tipos explícitos o `unknown`

## Frontend (Phaser)
- Una Scene por archivo en `src/scenes/`
- Game objects reutilizables en `src/components/`
- Estado del juego gestionado en `src/state/`
- Comunicación con backend en `src/api/`
- Referencia visual para las escenas en `docs/mockups/`:
  - `village_ui.jpg` — Layout del pueblo (plaza, tienda, portón, NPCs, HUD)
  - `dungeon_ui.jpg` — Layout de la mazmorra (oscuridad, altar, Sabio, luz de antorcha)
  - `victory_ui.jpg` — Pantalla de victoria (partículas, estadísticas, botón)
  - `game_over_ui.jpg` — Pantalla de derrota (razón, botón reiniciar)

## Backend (Lambda)
- Una función por archivo en `backend/functions/`
- Lógica compartida en `backend/shared/`
- Prompts de NPCs en `backend/prompts/`
- Types compartidos entre frontend y backend en `shared/types/`

## Errores
- Siempre usar try/catch en llamadas a Bedrock y DynamoDB
- Loguear errores con contexto (sessionId, npcId)
- Retornar fallbacks en personaje, nunca errores técnicos al jugador
