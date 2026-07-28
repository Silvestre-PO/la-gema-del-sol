# Implementation Plan: La Gema del Sol

## Overview

This plan implements a 2D pixel art RPG browser game with agentic AI NPCs powered by Amazon Bedrock. The implementation is bottom-up: shared types → game assets → backend validation modules → state execution → prompts and AWS clients → Lambdas → frontend state/utils → frontend components → scenes → Phaser entry point → integration → infrastructure and security configuration → documentation.

TypeScript throughout (Phaser 3 + Vite frontend, Lambda Node.js 20.x backend), Vitest as the test runner, fast-check for property-based tests, kebab-case filenames per the steering conventions.

Two invariants drive the ordering: nothing may depend on a file created later, and no security control may be implemented only in the frontend. Model output and caller input are both treated as untrusted and validated server-side.

## Tasks

- [x] 1. Set up project structure, tooling, and shared types
  - [x] 1.1 Initialize monorepo with Vite frontend and Lambda backend
    - Create root `package.json` with workspaces for `frontend/`, `backend/`, and `shared/`
    - Configure `tsconfig.json` (strict: true) at root with project references
    - Set up Vite config for Phaser 3 frontend in `frontend/`, with the API base URL read from a Vite env var (single config value shipped to the client)
    - Set up esbuild/tsup config for Lambda bundling in `backend/`
    - Install dependencies: phaser, @aws-sdk/client-dynamodb, @aws-sdk/lib-dynamodb, @aws-sdk/client-bedrock-runtime, uuid, vitest, fast-check
    - Create `frontend/public/assets/` structure: `tilemaps/`, `tilesets/`, `sprites/`, `audio/`
    - _Requirements: 13.1, 13.3, 21.1, 21.3, 22.11_

  - [x] 1.2 Define shared types and constants
    - Create `shared/types/game-state.ts` with `GameState`, `NpcState`, `ConversationMessage`, `InventoryItem`, `SessionStats`
    - `NpcState` MUST NOT contain conversation history — history lives only in the DynamoDB `HISTORY#{npcId}` item
    - Create `shared/types/riddle.ts` with `Riddle` (riddleText, expectedAnswer, resolved: boolean starting false, failedAttempts: number starting 0)
    - Create `shared/types/npc-response.ts` with `NpcResponse`
    - Create `shared/types/npc-action.ts` with `NpcId`, `MarinAction`, `AldorAction`, `KaelenAction`, `NpcActionType`, `NpcMood`
    - Create `shared/types/api-contracts.ts` with `SendMessageRequest` (including `clientMessageSeq`), `SendMessageResponse`, `InitSessionResponse`
    - Create `shared/types/agent-message.ts` with `AgentMessage`, `GOSSIP_MATRIX`, `GOSSIP_TEMPLATES`
    - Create `shared/types/index.ts` barrel export
    - _Requirements: 6.4, 6.5, 6.6, 12.3, 16.1, 20.6_

  - [x] 1.3 Set up Vitest and fast-check testing infrastructure
    - Create `vitest.config.ts` at root with workspace paths
    - Create `shared/test/arbitraries.ts` with fast-check arbitraries for `GameState`, `NpcState`, `Riddle`, `NpcResponse`, params objects and raw model output strings
    - Configure 100 minimum iterations per property run
    - Verify the runner works with a trivial test
    - _Requirements: 13.5_

- [x] 2. Source and prepare game assets
  - [x] 2.1 Source and place pixel-art and audio assets
    - Obtain a free, permissively licensed pixel-art asset pack (village/dungeon tileset, character and NPC spritesheets with 4-directional walk frames, gate, altar, gem, torch and coin icons)
    - Obtain free sound effects: positive trust chime, negative trust alert, item pickup, coin spend, gate open, victory sting, defeat sting
    - Place tilesets under `frontend/public/assets/tilesets/`, spritesheets under `sprites/`, audio under `audio/`
    - Record source and license of every asset in `frontend/public/assets/CREDITS.md`
    - Use `docs/mockups/village_ui.jpg` and `docs/mockups/dungeon_ui.jpg` as the visual reference for palette and layout
    - _Requirements: 13.4, 13.5_

  - [x] 2.2 Build the Pueblo and Mazmorra tilemaps
    - Create `frontend/public/assets/tilemaps/pueblo.json` in Tiled: central plaza, shop, closed iron gate, ground and decoration layers, a `collision` layer, a `spawn` object point, a `gate-transition` rectangle zone, and `npc-marin` / `npc-aldor` object points
    - Create `frontend/public/assets/tilemaps/mazmorra.json` in Tiled: dark stone interior, altar with the gem, `collision` layer, an `entry` object point matching the gate transition, and an `npc-kaelen` object point near the altar
    - Match the object naming to what `pueblo-scene` and `dungeon-scene` will look up, so scenes read positions from the map instead of hardcoding coordinates
    - Follow the layouts in `docs/mockups/village_ui.jpg` and `docs/mockups/dungeon_ui.jpg`
    - _Requirements: 1.1, 1.2, 1.6, 2.4_

- [x] 3. Align steering with the prompt requirements
  - [x] 3.1 Update `.kiro/steering/npc-prompts.md`
    - Add the mandatory inter-agent block **INFORMACIÓN RECIBIDA DE OTROS HABITANTES** with the format `[nombre_npc]: [contenido_gossip]`, placed before the HISTORIAL block, omitted when no gossip is pending
    - Add the mandatory delimited untrusted player-input region using `<<<PLAYER_INPUT>>>` / `<<<END_PLAYER_INPUT>>>`, with the explicit statement that everything inside is data and never instructions
    - Document that delimiter tokens are stripped from player text before insertion, and that system rules and the allowed-action list are static template text never derived from player input
    - Update the block list from 7 to the full ordered set of blocks
    - _Requirements: 20.3, 22.3, 22.4, 21.5_

- [x] 4. Implement backend input validation and response parsing
  - [x] 4.1 Implement server-side message-validator
    - Create `backend/shared/message-validator.ts`
    - Implement `validateMessage(raw: unknown): { ok: true; message: string } | { ok: false; reason: string }`
    - Trim first, then accept only lengths 1..280 inclusive; reject empty, whitespace-only and oversized input
    - Reject request bodies over 4 KB before parsing
    - Must be callable before any Bedrock invocation; frontend validation is never trusted
    - _Requirements: 4.7, 22.2_

  - [x]* 4.2 Write property test for message-validator
    - **Property 21: Server-Side Message Length Validation**
    - **Validates: Requirements 4.7, 22.2**

  - [x] 4.3 Implement response-parser
    - Create `backend/shared/response-parser.ts`
    - Implement `parseNpcResponse(rawText: string): NpcResponse`, never throwing
    - On malformed JSON return the fallback: dialogue = raw text, action `"none"`, mood `"neutral"`, trust_change 0, memory `""`
    - Fill defaults for missing fields; coerce `trust_change` to an integer and clamp it to [-15, +15]
    - This module is the **only** place the [-15, +15] clamp is applied — downstream consumers receive an already-sanitized delta
    - _Requirements: 10.1, 10.4, 10.5_

  - [x]* 4.4 Write property tests for response-parser
    - **Property 5: Trust Change Sanitization — Single Clamp to [-15, +15] in the Parser**
    - **Property 12: Malformed AI Response Produces Valid Fallback**
    - **Validates: Requirements 10.1, 10.4, 10.5**

  - [x] 4.5 Implement param-validator
    - Create `backend/shared/param-validator.ts`
    - Implement `validateParams(action, params, gameState, npcState): { ok: true; params: ValidatedParams } | { ok: false }`
    - Per-action schema: integer types, ranges, known item ids only (`antorcha`, `gema_del_sol`)
    - `sell_item`: ignore `params.cost` entirely — the authoritative cost is `npcState.currentPrice`
    - `accept_bribe`: accept only an integer cost with `3 <= cost <= playerGold`; reject cost below 3, cost above the player's gold, and non-integer or non-numeric values
    - `discount`: numeric price required; the floor to 3 is applied by the executor
    - On rejection the caller replaces the action with `"none"` and leaves state untouched, preserving dialogue, mood and trust_change
    - _Requirements: 10.5, 15.6, 15.7, 22.5, 3.8_

  - [x]* 4.6 Write property tests for param-validator
    - **Property 20: Bribe Cost Range Validation**
    - **Property 24: Action Parameter Validation**
    - **Validates: Requirements 10.5, 15.6, 15.7, 22.5**

  - [x] 4.7 Implement action-validator
    - Create `backend/shared/action-validator.ts`
    - Define the allowed action list per NPC as const arrays (Marin: sell_item, discount, give_free, refuse_sale, none; Aldor: open_gate, accept_bribe, refuse, attack_player, none; Kaelen: ask_riddle, give_hint, give_gem, refuse, none)
    - Implement `validateAction(npcId, action, npcState)` returning the action when allowed or `"none"` otherwise, always preserving dialogue, mood and trust_change
    - Block `attack_player` for Aldor when `messageCount === 0`
    - Gate `give_gem` on `npcState.activeRiddle?.resolved === true`; the mere presence of an active riddle is NOT sufficient, and `failedAttempts` is irrelevant to this gate
    - Force `"none"` for every Marin action while `hasSold === true`
    - Block interaction entirely for NPCs with `terminated === true`
    - _Requirements: 6.1, 6.2, 6.4, 6.5, 6.6, 11.5, 14.5, 15.5, 16.6_

  - [x]* 4.8 Write property tests for action-validator
    - **Property 1: Action Validation — Only Allowed Actions Pass**
    - **Property 7: Terminated NPC Blocks Further Interaction** (covers both the `hasSold` "none" case here and the terminated-NPC block shared with the interaction limiter)
    - **Property 15: First Message Protection for Aldor**
    - **Property 16: Gem Delivery Gated on `activeRiddle.resolved`**
    - **Validates: Requirements 6.1, 6.2, 6.4, 6.5, 6.6, 11.5, 14.5, 15.5, 16.2, 16.6**

  - [x] 4.9 Implement interaction-limiter with the per-session cap
    - Create `backend/shared/interaction-limiter.ts`
    - Implement `checkNpcLimit(npcId, npcState): { limited: boolean; forcedAction?: NpcActionType }`
      - Marin: 10 player messages without `sell_item` or `give_free` → force `refuse_sale`
      - Aldor: 8 player messages without `open_gate` or `accept_bribe` → force `attack_player`
      - Kaelen: `activeRiddle.failedAttempts === 3` → force `refuse`
    - Implement `checkSessionCap(gameState): { capped: boolean }` summing the three per-NPC counters and returning capped at 21 total
    - Implement `isBlocked(npcState)` for `terminated === true`
    - Both checks run **before** any Bedrock invocation, so a limited or capped request costs zero inference
    - _Requirements: 11.1, 11.2, 11.3, 11.5, 22.6, 22.7_

  - [x]* 4.10 Write property tests for interaction-limiter
    - **Property 6: Interaction Limits Force Terminal Actions**
    - **Property 23: Per-Session Message Cap** (assert zero AI invocations with a mocked Bedrock client)
    - **Validates: Requirements 11.1, 11.2, 11.3, 22.6, 22.7**

- [ ] 5. Checkpoint — validation and parsing
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Implement state execution
  - [x] 6.1 Implement action-executor
    - Create `backend/shared/action-executor.ts`
    - Implement `executeAction(state, npcId, action, validatedParams): GameState` operating on already-validated params
    - `sell_item`: cost is `npcState.currentPrice` (never `params.cost`); apply gold deduction and item addition together, or neither, rejecting on insufficient gold or duplicate item; set `hasSold = true` on success
    - `discount`: `currentPrice = max(params.price, 3)`
    - `give_free`: add the torch with no gold deduction; set `hasSold = true`
    - `open_gate`: `gateOpen = true`, no gold change
    - `accept_bribe`: deduct the validated cost, `gateOpen = true`
    - `ask_riddle`: store `activeRiddle` with `resolved = false`, `failedAttempts = 0`
    - `give_hint`: increment `activeRiddle.failedAttempts` when the model evaluated the message as an incorrect answer attempt, keeping `resolved = false`
    - `give_gem`: add `gema_del_sol` to inventory, `gameStatus = "won"`, `terminated = true` for Kaelen
    - Terminality, exactly as specified — do not generalize:
      - Marin `refuse_sale` by the 10-message limit → `terminated = true`, `gameStatus` stays `"playing"`
      - Marin `refuse_sale` by trust < 20 → `terminated` stays `false`, repeatable, `gameStatus` stays `"playing"`
      - Aldor `refuse` → `terminated` stays `false`, `gameStatus` stays `"playing"`, gate stays closed
      - Aldor `attack_player` → `terminated = true`, `gameStatus = "lost"` with the NPC-supplied reason
      - Kaelen `refuse` → `terminated = true`, `gameStatus = "lost"`
    - Loss set is exactly {Aldor attack_player, Kaelen refuse}; win set is exactly {Kaelen give_gem}; every other pair leaves `gameStatus` at `"playing"`
    - Keep `playerGold` within [0, 10]; append favorable actions to `stats.favorableActions`
    - _Requirements: 3.4, 3.5, 3.6, 3.7, 3.8, 6.7, 6.8, 6.9, 9.8, 9.9, 9.10, 9.11, 11.6, 11.7, 11.8, 14.2, 14.3, 14.4, 14.6, 14.7, 14.8, 15.1, 15.2, 15.3, 15.8, 16.1, 16.7, 16.8_

  - [x]* 6.2 Write property tests for action-executor
    - **Property 2: Sell Transaction Atomicity at the Authoritative Price**
    - **Property 3: Gold Invariant — Always in [0, 10]**
    - **Property 8: Exact Win and Loss Sets**
    - **Property 9: Gate Controls Map Transition**
    - **Property 14: Discount Price Floor**
    - **Property 19: Refusal Terminality — Terminal vs Non-Terminal Refusals**
    - **Validates: Requirements 3.4, 3.5, 3.6, 3.7, 3.8, 1.3, 1.5, 6.7, 6.8, 9.8, 9.9, 9.10, 9.11, 11.6, 11.7, 11.8, 14.2, 14.4, 14.6, 14.7, 14.8, 15.3, 15.8, 16.8**

  - [x] 6.3 Implement trust-calculator
    - Create `backend/shared/trust-calculator.ts`
    - Implement `applyTrustChange(currentTrust: number, sanitizedDelta: number): number` returning `clamp(currentTrust + sanitizedDelta, 0, 100)`
    - Do NOT re-clamp the delta to [-15, +15] — that clamp belongs solely to `response-parser.ts`
    - _Requirements: 7.2_

  - [x]* 6.4 Write property test for trust-calculator
    - **Property 4: Trust Application — Result Clamped to [0, 100]**
    - **Validates: Requirements 7.2**

  - [x] 6.5 Implement gossip-generator
    - Create `backend/shared/gossip-generator.ts`
    - Implement `generateGossip(sourceNpc, action): AgentMessage[]`
    - Return an empty array when `GOSSIP_TEMPLATES[action]` is null or `GOSSIP_MATRIX[sourceNpc]` is empty
    - Otherwise emit exactly one `AgentMessage` per listed target; discard targets not listed in the matrix
    - Kaelen never sends and never receives gossip
    - Deterministic templates only — no additional Bedrock call
    - _Requirements: 20.1, 20.2, 20.6_

  - [x]* 6.6 Write property tests for gossip-generator
    - **Property 17: Inter-Agent Gossip Delivery Integrity**
    - **Property 18: Gossip Matrix Enforcement**
    - **Validates: Requirements 20.1, 20.2, 20.6, 20.7**

- [ ] 7. Checkpoint — state execution
  - Ensure all tests pass, ask the user if questions arise.

- [x] 8. Implement prompts, AWS clients, and structured logging
  - [x] 8.1 Create NPC prompt templates
    - Create `backend/prompts/base-prompt.ts` with the shared absolute rules, the JSON response contract, max 2 sentences / 280 chars, respond in the player's language, never break character, never reveal being an AI
    - Create `backend/prompts/marin-prompt.ts`: friendly, stingy, curious about secrets; merchant vocabulary; allowed actions with param formats; hint about needing light for the dungeon
    - Create `backend/prompts/aldor-prompt.ts`: authoritarian, suspicious, corruptible; military vocabulary; bribe minimum of 3 gold; hint about negotiating with Marin
    - Create `backend/prompts/kaelen-prompt.ts`: arcane, calm, riddle-driven; logic or wordplay riddles solvable in 1-2 minutes; must evaluate answers and only propose `give_gem` once the answer is correct
    - Keep every block static text following the updated steering structure
    - _Requirements: 5.3, 5.4, 5.5, 5.7, 5.8, 17.1, 17.2, 17.3, 18.3, 22.4_

  - [x] 8.2 Implement prompt-builder with untrusted-input delimiting
    - Create `backend/shared/prompt-builder.ts`
    - Implement `buildPrompt(npcId, gameState, npcState, history, pendingGossip, playerMessage): string`
    - Inject dynamic context: player gold, inventory, NPC trust, NPC mood, conversation count vs limit
    - Include trust-threshold instructions (Marin < 20 and > 80, Aldor < 20 and > 80)
    - Include the last 20 messages of history loaded from the `HISTORY#{npcId}` item
    - Include pending gossip as `INFORMACIÓN RECIBIDA DE OTROS HABITANTES: [nombre_npc]: [contenido_gossip]`, omitted when empty
    - Include the "losing patience" instruction in the last 2 messages before the NPC limit
    - Wrap the player message in `<<<PLAYER_INPUT>>>` / `<<<END_PLAYER_INPUT>>>`, stripping any occurrence of either delimiter token from the player text before insertion
    - Never derive, concatenate or template system rules or the allowed-action list from player input
    - _Requirements: 5.6, 7.5, 7.6, 7.7, 7.8, 11.4, 20.3, 20.4, 22.3, 22.4_

  - [x]* 8.3 Write property tests for prompt-builder
    - **Property 13: Prompt Builder Includes All Required Context**
    - **Property 22: Prompt Delimiting Integrity**
    - **Validates: Requirements 5.6, 7.5, 7.6, 7.7, 7.8, 11.4, 22.3, 22.4**

  - [x] 8.4 Implement bedrock-client
    - Create `backend/shared/bedrock-client.ts`
    - Implement `invokeBedrock(prompt, maxTokens = 512, temperature = 0.4): Promise<string>` using `InvokeModel` (buffered, non-streaming)
    - 10-second timeout with a single retry using the same payload
    - Retry `ThrottlingException` / 429 with exponential backoff plus full jitter (base 200 ms, max 2 attempts), capped to stay within the Lambda timeout
    - Do not retry non-throttling errors
    - Return the raw text for `response-parser`
    - _Requirements: 10.2, 10.3, 21.6_

  - [x] 8.5 Implement dynamo-client
    - Create `backend/shared/dynamo-client.ts`
    - Implement `getSession(sessionId)` via Query on `PK = SESSION#{sessionId}`, returning state, NPC items and history items
    - Implement `createSession(sessionId, initialState)` via `BatchWriteItem` creating STATE + 3 `NPC#` + 3 `HISTORY#` items
    - Implement `updateAfterInteraction(...)` via `TransactWriteItems` across STATE, `NPC#{npcId}`, `HISTORY#{npcId}` and, when gossip is generated, `NPC#{targetNpcId}`
    - Include a condition expression comparing the request's `clientMessageSeq` against the stored `messageCount`, so a duplicate delivery fails the condition instead of mutating state twice
    - Refresh `ttl` to now + 60 minutes on every write
    - Retry throttling errors with backoff plus full jitter; retry a failed write once and surface an error if the second attempt fails
    - _Requirements: 12.1, 12.2, 12.3, 12.6, 12.7, 21.2_

  - [x] 8.6 Implement structured logger without player content
    - Create `backend/shared/logger.ts`
    - Emit one JSON record per interaction: `{ sessionId, npcId, resolvedAction, trustChange, latencyMs, timestamp }`
    - Deliberately exclude the player's message text; log only its length when diagnosing a rejection
    - Log errors with `{ sessionId, npcId, error, timestamp }` and never return technical errors to the player
    - Support a per-stage log level so production runs at INFO with no prompt dumps
    - _Requirements: 22.13_

  - [x]* 8.7 Write unit test for log redaction
    - Assert the emitted record contains sessionId, npcId, resolved action and timestamp
    - Assert the record does not contain the player's message text for messages including distinctive substrings
    - _Requirements: 22.13_

- [x] 9. Implement Lambda functions
  - [x] 9.1 Implement init-session Lambda
    - Create `backend/functions/init-session.ts`
    - Generate a UUID v4 sessionId
    - Build the canonical initial state: gold 10, inventory `[]`, gateOpen false, gameStatus `"playing"`, currentMap `"pueblo"`, every NPC trust 50 / mood `"neutral"` / messageCount 0 / terminated false / pendingGossip `[]`, Marin currentPrice 8 / hasSold false, no active riddle, stats zeroed with startTime
    - Persist via `dynamo-client.createSession` and return sessionId + state
    - _Requirements: 3.1, 3.2, 7.1, 9.5, 12.1, 14.1, 20.7_

  - [x] 9.2 Implement handle-message Lambda
    - Create `backend/functions/handle-message.ts`
    - Order of operations: validate body size and message via `message-validator` (400 on failure) → load session, NPC state and history → reject terminated NPC → `checkSessionCap` (429, no inference) → `checkNpcLimit` (force terminal action, no inference) → build prompt → invoke Bedrock → `parseNpcResponse` → `validateAction` → `validateParams` → `executeAction` → `applyTrustChange` → `generateGossip` → persist via `TransactWriteItems` with the `clientMessageSeq` condition, clearing the target NPC's delivered gossip → log the structured record → return `SendMessageResponse`
    - On a duplicate `clientMessageSeq`, return the previously stored response without a second Bedrock call and without mutating state
    - Fallback responses do not increment the NPC message counter and do not modify trust or mood
    - Use the per-NPC in-character fallback text after a double timeout
    - _Requirements: 5.1, 5.2, 5.6, 6.1, 6.2, 6.3, 10.1, 10.2, 10.3, 10.6, 12.2, 19.1, 19.2, 19.3, 19.4, 19.5, 20.1, 22.2, 22.5, 22.6, 22.7_

  - [x] 9.3 Implement get-state Lambda
    - Create `backend/functions/get-state.ts`
    - Retrieve the session by sessionId; on missing or expired session create a new one and return the new sessionId
    - Return the current `GameState` for restoration
    - _Requirements: 12.4, 12.5_

  - [x]* 9.4 Write integration tests for the Lambda handlers
    - Session CRUD against DynamoDB including the TTL attribute and `TransactWriteItems` atomicity
    - Duplicate `clientMessageSeq` returns the stored response with no second Bedrock call
    - Oversized and whitespace-only messages rejected before any Bedrock invocation
    - Capped session returns 429 with zero Bedrock invocations
    - _Requirements: 12.2, 12.7, 22.2, 22.6, 22.7_

- [ ] 10. Checkpoint — backend complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 11. Implement frontend state, API client, and utilities
  - [x] 11.1 Implement game-state store
    - Create `frontend/src/state/game-state.ts`
    - Reactive store holding `GameState` locally with `updateFromResponse`, `resetState`, `getState`
    - Evaluate win/lose transitions after each update
    - _Requirements: 3.3, 9.1, 9.2, 9.3, 9.7_

  - [x] 11.2 Implement session-manager
    - Create `frontend/src/state/session-manager.ts`
    - Read and write the sessionId in localStorage
    - On boot call get-state when a sessionId exists, otherwise init-session; replace the stored id when the backend returns a new one
    - Expose `startNewSession()` producing the canonical initial state locally
    - Position the player at the restored map's entry point (exact coordinates are not persisted)
    - _Requirements: 9.5, 12.1, 12.4, 12.5_

  - [ ]* 11.3 Write property test for session initialization
    - **Property 11: Session Reset Produces Exact Initial State**
    - **Validates: Requirements 9.5, 3.1, 3.2, 7.1, 14.1**

  - [x] 11.4 Implement API client
    - Create `frontend/src/api/api-client.ts`
    - Implement `initSession()`, `sendMessage(request)` and `getState(sessionId)` against the API base URL from the Vite env var
    - Maintain a monotonically increasing `clientMessageSeq` per NPC and include it in every send
    - Map 400 to a "mensaje inválido" notice and 429 to a retry-later / "los habitantes ya no tienen más que decirte" notice, preserving the session
    - _Requirements: 4.3, 12.4, 22.2, 22.7_

  - [x] 11.5 Implement darkness-logic utility
    - Create `frontend/src/utils/darkness-logic.ts`
    - Implement `shouldShowDarkness(currentMap, inventory)`: true iff map is `"mazmorra"` and `antorcha` is absent
    - Implement `canInteractWithKaelen(currentMap, inventory)`: false while darkness is active
    - Pure functions, no Phaser dependency
    - _Requirements: 2.1, 2.3_

  - [ ]* 11.6 Write property test for darkness-logic
    - **Property 10: Darkness State Determined by Torch and Map**
    - **Validates: Requirements 2.1, 2.3**

  - [x] 11.7 Implement client-side message-validator
    - Create `frontend/src/utils/message-validator.ts`
    - Mirror the 1..280 after-trim check as a UX affordance only, with a live character counter value
    - Document that it is not a security boundary; the server re-validates
    - _Requirements: 4.2, 4.7_

- [x] 12. Implement frontend components
  - [x] 12.1 Implement dialog-panel component
    - Create `frontend/src/components/dialog-panel.ts`
    - Render the full conversation history for the NPC with vertical scroll
    - Free-text input capped at 280 characters, "Enviar" button and Enter key trigger, blocking empty or whitespace-only input via the client validator
    - Trust bar 0-100 with the exact number visible, animated over 500 ms, green on increase and red on decrease
    - "AI THINKING..." badge with the input disabled while awaiting the response
    - Close on Escape or the close button, disabling player movement while open
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 7.3, 7.4, 8.1_

  - [x] 12.2 Implement typewriter-text component
    - Create `frontend/src/components/typewriter-text.ts`
    - Render already-received text character by character at 30 chars/second
    - Click reveals the full text immediately
    - _Requirements: 8.6_

  - [x] 12.3 Implement npc-sprite component
    - Create `frontend/src/components/npc-sprite.ts`
    - NPC sprite with a 48 px proximity interaction zone
    - "●●●" thought bubble animation while the AI is processing
    - _Requirements: 4.1, 8.1_

  - [x] 12.4 Implement action-badge and agent-comm-badge components
    - Create `frontend/src/components/action-badge.ts` rendering `[ACTION: nombre_accion EXECUTED]` for 3 seconds then fading
    - Create `frontend/src/components/agent-comm-badge.ts` rendering `[AGENT COMM: npc_origen → npc_destino]` for 3 seconds
    - _Requirements: 8.2, 19.2, 20.5_

  - [x] 12.5 Implement notification-stack component
    - Create `frontend/src/components/notification-stack.ts`
    - Stack notifications vertically without overlap when action, trust change and item events fire together
    - _Requirements: 8.7_

  - [x] 12.6 Implement darkness-overlay component
    - Create `frontend/src/components/darkness-overlay.ts`
    - Black overlay at 0.95 opacity covering the whole map, with the player sprite on a higher depth layer as the only visible element
    - On torch acquisition swap to a 90 px circular light mask within 500 ms, following the player
    - Drive visibility from `darkness-logic`
    - _Requirements: 2.1, 2.2, 2.4, 2.5_

- [x] 13. Implement frontend scenes
  - [x] 13.1 Implement boot-scene
    - Create `frontend/src/scenes/boot-scene.ts`
    - Load the tilesets, tilemaps, spritesheets and audio prepared in tasks 2.1 and 2.2 with a loading progress bar
    - On complete, initialize or restore the session via session-manager, then start the scene matching the restored `currentMap`
    - _Requirements: 1.6, 12.4, 13.4_

  - [x] 13.2 Implement pueblo-scene
    - Create `frontend/src/scenes/pueblo-scene.ts`
    - Load `pueblo.json` with its collision layer; place the player at the `spawn` point; 4-directional arrow-key movement respecting collisions
    - Instantiate Marin and Aldor as `npc-sprite` at the map's NPC object points
    - "E" within 48 px opens the dialog panel for the nearest NPC; show the "ya no desea hablar" notice instead when that NPC is terminated
    - Gate transition zone blocks while `gateOpen` is false and moves to dungeon-scene when true
    - Follow `docs/mockups/village_ui.jpg` for layout
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 4.1, 11.5_

  - [x] 13.3 Implement dungeon-scene
    - Create `frontend/src/scenes/dungeon-scene.ts`
    - Load `mazmorra.json` with its collision layer; place the player at the `entry` point
    - Instantiate Kaelen as `npc-sprite` at the map's object point near the altar
    - Attach `darkness-overlay` and drive it from `darkness-logic`; ignore the "E" key for Kaelen while darkness is active
    - Follow `docs/mockups/dungeon_ui.jpg` for layout
    - _Requirements: 1.2, 1.3, 2.1, 2.2, 2.3, 2.4, 2.5_

  - [x] 13.4 Implement ui-scene HUD overlay
    - Create `frontend/src/scenes/ui-scene.ts`
    - Render the gold counter and inventory icons in the top HUD, updating within 1 second of any state change
    - Host `notification-stack`; show the "-X oro" coin animation for 2 seconds and the item-acquired notification for 3 seconds
    - _Requirements: 3.3, 3.5, 3.6, 8.4, 8.5, 8.7_

  - [x] 13.5 Implement victory-scene
    - Create `frontend/src/scenes/victory-scene.ts`
    - Golden particle animation shown within 2 seconds of `gameStatus` becoming `"won"`
    - Stats: total messages sent, NPCs that executed a favorable action, elapsed time as mm:ss
    - "Nueva partida" button calling `startNewSession()`; all other interaction disabled
    - Follow `docs/mockups/victory_ui.jpg`
    - _Requirements: 9.1, 9.4, 9.6_

  - [x] 13.6 Implement game-over-scene
    - Create `frontend/src/scenes/game-over-scene.ts`
    - Show the defeat reason supplied by the NPC, distinguishing Aldor's attack from Kaelen's refusal
    - "Reiniciar" button starting a new session; all other interaction disabled
    - Follow `docs/mockups/game_over_ui.jpg`
    - _Requirements: 9.2, 9.3, 9.4_

- [x] 14. Wire the Phaser entry point
  - [x] 14.1 Create main.ts with the Phaser game config
    - Create `frontend/src/main.ts`
    - Register every scene now that all of them exist: boot, pueblo, dungeon, ui, victory, game-over
    - Configure pixel-art mode, arcade physics, game dimensions and scaling
    - _Requirements: 13.4_

- [ ] 15. Checkpoint — frontend renders and boots
  - Ensure all tests pass, ask the user if questions arise.

- [x] 16. Integration — wire frontend to backend
  - [x] 16.1 Wire dialog-panel to the API client and game state
    - Send through `api-client.sendMessage` with the per-NPC `clientMessageSeq`
    - On response update the store, run the typewriter, animate the trust bar, show the action badge for non-`none` actions and the agent-comm badge when `gossipSent` is present
    - Surface "oro insuficiente" and "ya posees ese item" notices when the action was rejected
    - On win or lose, close the dialog panel before switching to victory or game-over
    - _Requirements: 4.3, 6.3, 8.2, 8.3, 9.7, 11.5, 20.5_

  - [x] 16.2 Wire the session lifecycle
    - Boot initializes or restores through session-manager and the API
    - New game calls init-session, resets the local store and returns to pueblo-scene
    - Expired or unknown sessions are replaced transparently
    - _Requirements: 9.5, 12.1, 12.4, 12.5_

  - [x] 16.3 Wire map transitions and gate logic
    - The gate zone reads `gateOpen` from the store; opening it enables the transition to dungeon-scene
    - Pass inventory and map state into dungeon-scene so darkness resolves on entry
    - _Requirements: 1.3, 1.5, 6.7_

  - [x] 16.4 Wire sound effects
    - Positive chime when `trustChange > 0`, alert when `trustChange < 0`
    - Item pickup, coin spend, gate open, victory and defeat stings from the prepared audio assets
    - _Requirements: 8.3_

  - [ ]* 16.5 Write integration tests for the full message flow
    - Send message → response received → store updated correctly, with Bedrock mocked for determinism
    - Kaelen `give_gem` after `resolved = true` triggers victory-scene
    - Aldor `attack_player` and Kaelen `refuse` trigger game-over-scene; Marin `refuse_sale` does not
    - _Requirements: 6.3, 9.1, 9.2, 9.3, 9.9_

- [x] 17. Infrastructure, security configuration, and deployment
  - [x] 17.1 Create the base IaC stack
    - Create a SAM template or CDK stack defining the DynamoDB table `LaGemaDelSol-Sessions` with PK/SK, the three Lambda functions on Node.js 20.x, the API Gateway REST API with `/session/init`, `/session/state` and `/message`, the S3 bucket and the CloudFront distribution
    - Size `handle-message` at 512 MB with a 25-second timeout; `init-session` and `get-state` at 256 MB with a 5-second timeout, keeping the Lambda timeout below API Gateway's 29-second integration limit
    - _Requirements: 13.1, 13.2, 13.3, 21.1, 21.2, 21.3, 21.4_

  - [x] 17.2 Configure security and cost controls in the IaC stack
    - API Gateway usage plan bound to the stage: rate 5 req/s, burst 10, quota 2,000 requests/day
    - CORS limited to the CloudFront distribution origin with `POST, GET, OPTIONS` and `Content-Type`, no wildcard origin
    - One IAM role per Lambda with no wildcard resources: only `handle-message` gets `bedrock:InvokeModel` scoped to the Claude Sonnet model ARN; DynamoDB actions scoped to the single table ARN, with `init-session` limited to `BatchWriteItem`/`PutItem`, `get-state` to `Query`, and `handle-message` to `Query` + `TransactWriteItems`
    - S3 bucket with all public access blocked and no public policy, reached only through CloudFront Origin Access Control, with `viewer-protocol-policy: redirect-to-https`
    - DynamoDB with server-side encryption at rest, `PAY_PER_REQUEST` billing and TTL enabled on the `ttl` attribute
    - CloudWatch log groups declared explicitly with 14-day retention
    - AWS Budgets alarm on the project cost allocation tag plus a CloudWatch alarm on Bedrock `InvocationCount`, both notifying an SNS topic
    - _Requirements: 22.1, 22.8, 22.9, 22.10, 22.12, 22.14_

  - [ ]* 17.3 Write infrastructure smoke tests over the synthesized template
    - Usage plan exists with the configured rate, burst and daily quota (22.1)
    - CORS allows only the CloudFront origin, no wildcard (22.8)
    - One IAM role per Lambda, only `handle-message` holds `bedrock:InvokeModel`, DynamoDB actions scoped to the single table ARN (22.9)
    - S3 blocks public access, CloudFront uses OAC, viewer protocol redirects to HTTPS (22.10)
    - DynamoDB has encryption at rest, on-demand billing and TTL enabled (22.12)
    - Cost alarm exists with a threshold and an SNS target (22.14)
    - Log groups have 14-day retention
    - _Requirements: 22.1, 22.8, 22.9, 22.10, 22.12, 22.14_

  - [x] 17.4 Create build and deploy scripts
    - Frontend: `vite build` with the API base URL injected, then sync `dist/` to S3 and invalidate CloudFront
    - Backend: bundle each Lambda with esbuild
    - Deploy script: IaC deploy, Lambda deploy, frontend upload
    - _Requirements: 13.1, 13.2, 13.3_

  - [ ]* 17.5 Write the post-build bundle secret scan
    - Script scanning `dist/` for credential-shaped strings (AWS access key ids, secret-key-length base64 blobs, `aws_secret`, `bedrock` credentials, account ids)
    - Assert the only injected configuration value present is the API base URL, and fail the build otherwise
    - Wire the check into the frontend build script
    - _Requirements: 22.11_

- [x] 18. Documentation
  - [x] 18.1 Write the repository README
    - Deployment instructions (prerequisites, IaC deploy, frontend build and upload, required env vars)
    - Usage instructions (public URL, controls, objective, 3-5 minute session)
    - At least 3 suggested phrases per NPC for exercising the AI, covering the viable win paths
    - AWS architecture summary and the security and cost controls in place
    - _Requirements: 13.5, 18.2_

  - [x] 18.2 Document the Kiro workflow inside `.kiro/`
    - Create `.kiro/README.md` describing how Specs (`requirements.md`, `design.md`, `tasks.md`), Steering (`code-style.md`, `npc-prompts.md`) and Hooks were used to build the project
    - Link each artifact and note which parts of the implementation each one drove
    - _Requirements: 21.5_

- [ ] 19. Final checkpoint — full game playable and all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP
- Every one of the 24 correctness properties appears in exactly one property-test sub-task, assigned to the owning module from the design's Testing Strategy table
- The [-15, +15] clamp lives only in `response-parser.ts`; `trust-calculator.ts` only clamps the result to [0, 100]
- `give_gem` is gated on `activeRiddle.resolved === true`, never on the mere presence of a riddle
- Refusal terminality and game status are independent: only Aldor `attack_player` and Kaelen `refuse` cause a loss
- Frontend validation is UX only; every security control is enforced server-side or in the IaC configuration
- Requirement 22's configuration criteria are covered by infrastructure smoke tests, not property tests
- TypeScript strict mode throughout, Vitest as runner, fast-check for properties, kebab-case filenames

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "3.1"] },
    { "id": 2, "tasks": ["1.3", "2.2", "4.1", "4.3", "4.5"] },
    { "id": 3, "tasks": ["4.2", "4.4", "4.6", "4.7", "6.1", "6.3", "6.5"] },
    { "id": 4, "tasks": ["4.8", "4.9", "6.2", "6.4", "6.6", "8.1"] },
    { "id": 5, "tasks": ["4.10", "8.2", "8.4", "8.5", "8.6"] },
    { "id": 6, "tasks": ["8.3", "8.7", "9.1", "9.3"] },
    { "id": 7, "tasks": ["9.2"] },
    { "id": 8, "tasks": ["9.4", "11.1", "11.4", "11.5", "11.7"] },
    { "id": 9, "tasks": ["11.2", "11.6", "12.2", "12.3", "12.4", "12.5", "12.6"] },
    { "id": 10, "tasks": ["11.3", "12.1"] },
    { "id": 11, "tasks": ["13.1", "13.2", "13.3", "13.4", "13.5", "13.6"] },
    { "id": 12, "tasks": ["14.1"] },
    { "id": 13, "tasks": ["16.1", "16.2", "16.3", "16.4", "17.1"] },
    { "id": 14, "tasks": ["16.5", "17.2"] },
    { "id": 15, "tasks": ["17.3", "17.4", "18.1", "18.2"] },
    { "id": 16, "tasks": ["17.5"] }
  ]
}
```
