# Design Document — La Gema del Sol

## Overview

"La Gema del Sol" is a 2D pixel art RPG browser game where NPCs possess agentic AI powered by Amazon Bedrock. The player must navigate two maps (Pueblo and Mazmorra), negotiate with three NPCs using free natural language, and obtain the Sun Gem to win. Each session lasts 3-5 minutes.

The system follows a client-server architecture where:
- **Frontend** (Phaser 3 + TypeScript + Vite): Handles rendering, player input, dialogue UI, and visual feedback
- **Backend** (AWS Lambda + API Gateway): Orchestrates NPC AI calls, validates actions, manages game state
- **AI Engine** (Amazon Bedrock - Claude Sonnet): Generates NPC responses with structured JSON output including tool calls
- **Persistence** (DynamoDB): Stores session state, conversation history, and NPC trust values

The game loop is: Player speaks → Backend builds context → Bedrock generates response → Backend validates & executes action → Frontend animates result.

### Key Design Decisions

1. **Single Lambda function** for all NPC interactions — reduces cold starts and simplifies deployment for a hackathon timeline
2. **DynamoDB single-table design** — one table holds sessions, NPC states, and conversation history using composite keys
3. **Structured JSON output** from Bedrock — the NPC prompt forces a JSON schema that acts as "tool calling", enabling action execution without a separate tool-use API
4. **Buffered inference + frontend typewriter simulation** — the backend invokes Bedrock with a non-streaming request and buffers the complete response before parsing and validating the action. Streaming is deliberately not used: the action, params and trust_change are only trustworthy once the full JSON is available and server-side validation has run. Perceived latency is mitigated entirely in the frontend by the "AI THINKING..." indicator and a simulated typewriter effect (30 chars/second) over the already-received dialogue text (Requirements 21.6, 8.6, 8.1)
5. **Session-based state (no auth)** — UUID sessionId stored in localStorage, TTL-based expiry in DynamoDB
6. **Defense in depth for a public unauthenticated endpoint** — API Gateway usage plan throttling, a per-session message cap, and server-side validation of every model-produced value keep Bedrock cost bounded and model output untrusted (see "Security and Cost Controls")

## Architecture

```mermaid
graph TB
    subgraph "Browser (Frontend)"
        A[Phaser 3 Game Engine] --> B[Scene Manager]
        B --> C[PuebloScene]
        B --> D[DungeonScene]
        B --> E[UIScene - HUD/Dialog overlay]
        A --> F[GameStateManager]
        F --> G[API Client]
    end

    subgraph "AWS Cloud"
        G -->|HTTPS REST| H[API Gateway]
        H --> I[Lambda: handle-message]
        I --> J[DynamoDB: GameSessions]
        I --> K[Amazon Bedrock - Claude Sonnet]
        
        H --> L[Lambda: init-session]
        L --> J
        
        H --> M[Lambda: get-state]
        M --> J
    end

    subgraph "Hosting"
        N[S3 Bucket] --> O[CloudFront CDN]
        O -->|Serves| A
    end
```

### Request Flow — Player Sends Message

```mermaid
sequenceDiagram
    participant P as Player (Browser)
    participant FE as Frontend (Phaser)
    participant API as API Gateway
    participant LM as Lambda (handle-message)
    participant DB as DynamoDB
    participant BR as Bedrock (Claude)

    P->>FE: Types message + Enter
    FE->>FE: Disable input, show "AI THINKING..."
    FE->>API: POST /message {sessionId, npcId, text}
    API->>API: Usage plan throttle + daily quota
    API->>LM: Invoke
    LM->>LM: Validate message length (1-280 after trim)
    LM->>DB: Get session state + conversation history (HISTORY#npcId)
    DB-->>LM: GameState + history
    LM->>LM: Check per-NPC limits + per-session cap (21)
    alt Session cap reached
        LM-->>API: 429 (no Bedrock invocation)
    else Per-NPC limit reached
        LM->>LM: Force terminal action (no Bedrock invocation)
    else Normal flow
        LM->>LM: Build prompt (rules + context + delimited player text)
        LM->>BR: InvokeModel (prompt, maxTokens:512, temp:0.4, buffered)
        BR-->>LM: Complete JSON response
        LM->>LM: Parse JSON, clamp trust_change to [-15,+15]
        LM->>LM: Validate action against NPC allowed list
        LM->>LM: Validate params (cost range, item ids, riddle.resolved)
    end
    LM->>DB: Update state (trust, gold, inventory, history, mood)
    DB-->>LM: Success
    LM-->>API: Response {dialogue, action, params, mood, trust_change, newState}
    API-->>FE: 200 OK
    FE->>FE: Animate typewriter dialogue
    FE->>FE: Show action badge (if action != none)
    FE->>FE: Animate trust bar change
    FE->>FE: Update HUD (gold, inventory)
    FE->>FE: Check win/lose conditions
    FE->>P: Re-enable input
```

### Inter-Agent Messaging Flow (Multi-Agent System)

```mermaid
sequenceDiagram
    participant P as Player
    participant LM as Lambda
    participant DB as DynamoDB

    Note over P,DB: Player talks to Marin, Marin executes sell_item
    LM->>LM: Action executed: sell_item
    LM->>LM: Lookup GOSSIP_MATRIX[marin] → [aldor]
    LM->>LM: Lookup GOSSIP_TEMPLATES[sell_item] → message
    LM->>DB: Append gossip to NPC#aldor.pendingGossip[]
    LM-->>P: Response + gossipSent: {marin → aldor}
    P->>P: Show badge [AGENT COMM: Marin → Aldor]

    Note over P,DB: Later, player talks to Aldor
    LM->>DB: Get NPC#aldor (includes pendingGossip)
    LM->>LM: Build prompt with "INFORMACIÓN RECIBIDA: Marin dice..."
    LM->>LM: Clear pendingGossip after inclusion
    LM->>DB: Update NPC#aldor (pendingGossip=[])
    Note over P: Aldor responds knowing about Marin interaction
```

### API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/session/init` | POST | Creates new session, returns sessionId + initial state |
| `/session/state` | GET | Retrieves current game state for a sessionId |
| `/message` | POST | Sends player message to NPC, returns AI response + state changes |

## Components and Interfaces

### Frontend Components

```
src/
├── scenes/
│   ├── boot-scene.ts          # Asset loading
│   ├── pueblo-scene.ts        # Village map with Marin + Aldor
│   ├── dungeon-scene.ts       # Dungeon map with darkness + Kaelen
│   ├── ui-scene.ts            # HUD overlay (gold, inventory, notifications)
│   ├── victory-scene.ts       # Win screen with stats
│   └── game-over-scene.ts     # Lose screen with reason
├── components/
│   ├── dialog-panel.ts        # Conversation UI (history, input, trust bar)
│   ├── npc-sprite.ts          # NPC with interaction zone + thought bubble
│   ├── action-badge.ts        # Floating "[ACTION: xxx EXECUTED]" notification
│   ├── agent-comm-badge.ts    # Floating "[AGENT COMM: X → Y]" notification
│   ├── notification-stack.ts  # Stacked notifications manager
│   ├── darkness-overlay.ts    # Dungeon darkness + torch light mask
│   └── typewriter-text.ts     # Character-by-character text renderer
├── state/
│   ├── game-state.ts          # Central state store (gold, inventory, trust, etc.)
│   └── session-manager.ts     # localStorage sessionId + init/restore logic
├── utils/
│   ├── darkness-logic.ts      # Pure predicate: darkness active / Kaelen interactable
│   └── message-validator.ts   # Client-side 1-280 char check (mirrors server validator)
├── api/
│   └── api-client.ts          # HTTP calls to backend endpoints
└── main.ts                    # Phaser config + scene registration
```

### Backend Components

```
backend/
├── functions/
│   ├── handle-message.ts      # Main NPC interaction handler
│   ├── init-session.ts        # Session creation
│   └── get-state.ts           # State retrieval
├── shared/
│   ├── dynamo-client.ts       # DynamoDB operations
│   ├── bedrock-client.ts      # Bedrock invocation wrapper
│   ├── action-validator.ts    # Validates NPC actions against allowed list
│   ├── param-validator.ts     # Validates model-supplied params (costs, item ids, numbers)
│   ├── action-executor.ts     # Applies validated actions to game state
│   ├── response-parser.ts     # Parses Bedrock JSON + clamps trust_change to [-15,+15]
│   ├── trust-calculator.ts    # Applies sanitized delta, clamps resulting trust to [0,100]
│   ├── message-validator.ts   # Server-side 1-280 char validation of player input
│   ├── prompt-builder.ts      # Assembles NPC prompt with delimited untrusted player text
│   ├── interaction-limiter.ts # Per-NPC message limits + per-session 21-message cap
│   └── gossip-generator.ts   # Inter-agent messaging: generates gossip from actions
├── prompts/
│   ├── base-prompt.ts         # Shared rules (JSON format, character rules)
│   ├── marin-prompt.ts        # Merchant personality + actions
│   ├── aldor-prompt.ts        # Guard personality + actions
│   └── kaelen-prompt.ts       # Sage personality + actions
└── shared/types/              # Shared types (also used by frontend)
    ├── game-state.ts
    ├── riddle.ts
    ├── npc-response.ts
    ├── npc-action.ts
    ├── agent-message.ts
    └── api-contracts.ts
```

**Module decisions:**
- The per-session total message cap (21 = 10 Marin + 8 Aldor + 3 Kaelen) is **folded into `interaction-limiter.ts`** rather than living in a separate `session-message-cap.ts`. Both checks are the same concern (counting messages and deciding whether the AI engine may be invoked), and keeping them together avoids two modules reading the same counters.
- `response-parser.ts` is the **single place** where `trust_change` is clamped to [-15, +15]. `trust-calculator.ts` never re-clamps the delta; it only applies an already-sanitized delta and clamps the *result* to [0, 100]. This avoids double clamping and keeps one owner per invariant.
- `param-validator.ts` is the single place where model-supplied `params` are checked (numeric types, ranges, known item ids) before `action-executor.ts` touches state.

### Key Interfaces

```typescript
// shared/types/game-state.ts
interface GameState {
  sessionId: string;
  currentMap: 'pueblo' | 'mazmorra';
  playerGold: number;
  inventory: InventoryItem[];
  gateOpen: boolean;
  gameStatus: 'playing' | 'won' | 'lost';
  loseReason?: string;
  npcs: Record<NpcId, NpcState>;
  stats: SessionStats;
  createdAt: number;
  updatedAt: number;
  ttl: number;
}

interface NpcState {
  trust: number;
  mood: NpcMood;
  messageCount: number;
  memory: string[];            // Rolling per-NPC memory summaries
  hasSold?: boolean;           // Marin: torch already sold/given
  currentPrice?: number;       // Marin: authoritative torch price for sell_item
  activeRiddle?: Riddle;       // Kaelen: current riddle (holds resolved + failedAttempts)
  terminated?: boolean;        // NPC refused further interaction (Accion_Terminal)
  pendingGossip: AgentMessage[]; // Inter-agent messages pending delivery
}
// NOTE: conversation history is NOT part of NpcState. It lives exclusively in the
// DynamoDB item SK=`HISTORY#{npcId}` (single source of truth) and is loaded
// separately by handle-message, then passed into the prompt-builder. This avoids
// two divergent copies of the same conversation.

// shared/types/riddle.ts
interface Riddle {
  riddleText: string;
  expectedAnswer: string;
  resolved: boolean;      // starts false; must be true before give_gem is allowed
  failedAttempts: number; // starts 0; at 3 Kaelen forces refuse
}

interface ConversationMessage {
  role: 'player' | 'npc';
  text: string;
  timestamp: number;
}

interface InventoryItem {
  id: 'antorcha' | 'gema_del_sol';
  name: string;
  icon: string;
}

interface SessionStats {
  totalMessages: number;       // Counts player messages (fallbacks excluded)
  startTime: number;
  favorableActions: Array<{ npcId: NpcId; action: NpcActionType }>;
}

// shared/types/npc-response.ts
interface NpcResponse {
  dialogue: string;
  action: NpcActionType;
  params: Record<string, unknown>;
  mood: NpcMood;
  trust_change: number;
  memory: string;
}

// shared/types/npc-action.ts
type NpcId = 'marin' | 'aldor' | 'kaelen';

type MarinAction = 'sell_item' | 'discount' | 'give_free' | 'refuse_sale' | 'none';
type AldorAction = 'open_gate' | 'accept_bribe' | 'refuse' | 'attack_player' | 'none';
type KaelenAction = 'ask_riddle' | 'give_hint' | 'give_gem' | 'refuse' | 'none';
type NpcActionType = MarinAction | AldorAction | KaelenAction;

type NpcMood = 'neutral' | 'pleased' | 'annoyed' | 'suspicious' | 'angry';

// shared/types/api-contracts.ts
interface SendMessageRequest {
  sessionId: string;
  npcId: NpcId;
  message: string;          // Re-validated server-side: 1-280 chars after trim
  clientMessageSeq: number; // Idempotency guard against duplicate delivery
}

interface SendMessageResponse {
  dialogue: string;
  action: NpcActionType;
  params: Record<string, unknown>;
  mood: NpcMood;
  trustChange: number;
  newState: Partial<GameState>;
  gossipSent?: { source: NpcId; target: NpcId }; // Inter-agent comm event for UI badge
}

interface InitSessionResponse {
  sessionId: string;
  state: GameState;
}

// shared/types/agent-message.ts
interface AgentMessage {
  sourceNpc: NpcId;
  targetNpc: NpcId;
  content: string;
  action: NpcActionType;
  timestamp: number;
  delivered: boolean;
}

// Gossip communication matrix (who can message whom)
const GOSSIP_MATRIX: Record<NpcId, NpcId[]> = {
  marin: ['aldor'],      // Marin gossips to Aldor
  aldor: ['marin'],      // Aldor gossips to Marin
  kaelen: [],            // Kaelen is isolated in the dungeon
};

// Deterministic gossip templates (no Bedrock call needed).
// Non-null entries are exactly the six gossip triggers of Requirement 20.1:
// sell_item, give_free, discount, refuse_sale, open_gate, accept_bribe.
const GOSSIP_TEMPLATES: Record<NpcActionType, string | null> = {
  sell_item: "El aventurero compró la antorcha. Tiene monedas y parece decidido.",
  give_free: "Le regalé la antorcha al aventurero. Me contó algo que vale más que oro.",
  discount: "Le hice descuento al aventurero. Es buen negociador, ten cuidado.",
  refuse_sale: "Eché al aventurero de mi tienda. No es de fiar.",
  open_gate: "Dejé pasar al aventurero. Parece que tiene un propósito legítimo.",
  accept_bribe: "El aventurero me sobornó para pasar. Tiene recursos.",
  // attack_player stays null on purpose: it sets gameStatus="lost", the session ends,
  // and the player can never open a dialog again — the message could never be delivered.
  attack_player: null,
  refuse: null,          // Non-terminal refusal (Aldor): nothing worth reporting
  ask_riddle: null,      // Kaelen is isolated: no outbound gossip
  give_hint: null,
  give_gem: null,        // Ends the session with a win: no delivery window
  none: null,            // No gossip on no-action
};
```

### Component Interaction: DialogPanel ↔ API ↔ Backend

```mermaid
graph LR
    subgraph DialogPanel
        A[Input Field] --> B[Send Button]
        C[Message History]
        D[Trust Bar]
        E[Typing Indicator]
    end

    subgraph APIClient
        F[sendMessage]
        G[initSession]
    end

    subgraph GameStateManager
        H[updateState]
        I[checkWinLose]
    end

    B -->|message text| F
    F -->|response| C
    F -->|trustChange| D
    F -->|newState| H
    H --> I
```

## Data Models

### DynamoDB Single-Table Design

**Table Name:** `LaGemaDelSol-Sessions`

| PK | SK | Attributes |
|----|-----|------------|
| `SESSION#{sessionId}` | `STATE` | playerGold, inventory, gateOpen, gameStatus, loseReason, currentMap, stats, createdAt, updatedAt, ttl |
| `SESSION#{sessionId}` | `NPC#{npcId}` | trust, mood, messageCount, hasSold, currentPrice, activeRiddle {riddleText, expectedAnswer, resolved, failedAttempts}, terminated, memory[], pendingGossip[] |
| `SESSION#{sessionId}` | `HISTORY#{npcId}` | messages[] (last 20) — **single source of truth for conversation history** |

`activeRiddle.failedAttempts` is the only counter of wrong riddle answers; the NPC item does not duplicate it. Likewise, conversation history exists only in the `HISTORY#{npcId}` item and is never mirrored inside the NPC item.

**Access Patterns:**

1. **Get full session state**: Query PK=`SESSION#{sessionId}` — returns all items (state + NPCs + histories)
2. **Update after NPC interaction**: TransactWriteItems updating STATE + NPC#{npcId} + HISTORY#{npcId} + target NPC#{targetNpcId} (gossip) atomically
3. **Init session**: BatchWriteItem creating STATE + 3 NPC items + 3 HISTORY items (pendingGossip=[] for each NPC)
4. **TTL expiration**: DynamoDB auto-deletes items where `ttl < now()` (set to 60 min after last update)

### DynamoDB Item Examples

```json
// Session State item
{
  "PK": "SESSION#a1b2c3d4-...",
  "SK": "STATE",
  "playerGold": 10,
  "inventory": [],
  "gateOpen": false,
  "gameStatus": "playing",
  "currentMap": "pueblo",
  "stats": { "totalMessages": 0, "startTime": 1700000000, "favorableActions": [] },
  "createdAt": 1700000000,
  "updatedAt": 1700000000,
  "ttl": 1700003600
}

// NPC State item (Marin example)
{
  "PK": "SESSION#a1b2c3d4-...",
  "SK": "NPC#marin",
  "trust": 50,
  "mood": "neutral",
  "messageCount": 0,
  "hasSold": false,
  "currentPrice": 8,
  "terminated": false,
  "memory": [],
  "pendingGossip": []
}

// Conversation History item
{
  "PK": "SESSION#a1b2c3d4-...",
  "SK": "HISTORY#marin",
  "messages": [
    { "role": "player", "text": "Hola, qué vendes?", "timestamp": 1700000100 },
    { "role": "npc", "text": "¡Bienvenido! Tengo una antorcha mágica...", "timestamp": 1700000102 }
  ]
}
```

### State Transitions

```mermaid
stateDiagram-v2
    [*] --> Playing: init-session
    Playing --> Playing: NPC interaction (normal)
    Playing --> Playing: Marin refuse_sale (terminated only, status stays playing)
    Playing --> Playing: Aldor refuse (non-terminal, status stays playing)
    Playing --> Won: Kaelen executes give_gem
    Playing --> Lost: Aldor executes attack_player
    Playing --> Lost: Kaelen executes refuse (3 failed attempts)
    Won --> [*]: New session
    Lost --> [*]: New session
```

**Refusal terminality is independent from game status** (Requirements 11.6-11.8, 14.7-14.8, 15.8, 16.8):

| NPC + action | Trigger | `terminated` | `gameStatus` |
|--------------|---------|--------------|--------------|
| Marin `refuse_sale` | trust < 20 | false (repeatable) | playing |
| Marin `refuse_sale` | 10-message limit | true | playing |
| Aldor `refuse` | any | false | playing |
| Aldor `attack_player` | trust/lies or 8-message limit | true | lost |
| Kaelen `refuse` | 3 failed riddle attempts | true | lost |
| Kaelen `give_gem` | riddle resolved | true | won |

### Trust Value Behavior Map

| NPC | Trust < 20 | Trust 20-80 | Trust > 80 |
|-----|-----------|-------------|------------|
| Marin | refuse_sale always | Normal negotiation | May discount/give_free proactively |
| Aldor | attack_player likely | Normal interaction | open_gate without bribe |
| Kaelen | — | Normal riddle flow | — |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Action Validation — Only Allowed Actions Pass

*For any* NPC identifier and any action string, the action validator SHALL accept the action if and only if it belongs to that NPC's predefined allowed action list (Marin: sell_item, discount, give_free, refuse_sale, none; Aldor: open_gate, accept_bribe, refuse, attack_player, none; Kaelen: ask_riddle, give_hint, give_gem, refuse, none). Invalid actions SHALL be replaced with "none" while preserving dialogue, mood, and trust_change.

**Validates: Requirements 6.1, 6.2, 6.4, 6.5, 6.6**

### Property 2: Sell Transaction Atomicity at the Authoritative Price

*For any* game state and *any* params object returned by the AI engine, executing a sell_item action SHALL use `npcState.currentPrice` from the game state as the authoritative cost and SHALL discard any `params.cost` value supplied by the model. If playerGold >= currentPrice AND the item is not already in inventory, the result SHALL be playerGold decreased by exactly currentPrice AND the item added to inventory. If either condition fails (insufficient gold OR duplicate item), BOTH playerGold and inventory SHALL remain unchanged.

**Validates: Requirements 3.4, 3.5, 3.6, 3.8, 14.4, 14.6**

### Property 3: Gold Invariant — Always in [0, 10]

*For any* sequence of valid game actions applied to an initial state (gold=10), the playerGold value SHALL always remain within the range [0, 10] inclusive, regardless of the actions executed.

**Validates: Requirements 3.7**

### Property 4: Trust Application — Result Clamped to [0, 100]

*For any* NPC with any current trust value in [0, 100] and *any* already-sanitized delta in [-15, +15], `trust-calculator.ts` SHALL produce exactly clamp(currentTrust + delta, 0, 100). The trust calculator SHALL NOT re-clamp the delta itself — it receives the delta already sanitized (see Property 5) and owns only the [0, 100] bound on the result.

**Validates: Requirements 7.2**

### Property 5: Trust Change Sanitization — Single Clamp to [-15, +15] in the Parser

*For any* value returned as trust_change by the AI engine (including non-integers, missing values, and values of arbitrary magnitude), `response-parser.ts` SHALL be the single component that normalizes it to an integer within [-15, +15]. Every downstream consumer SHALL receive an already-sanitized delta, so the [-15, +15] clamp is applied exactly once per interaction.

**Validates: Requirements 10.4**

### Property 6: Interaction Limits Force Terminal Actions

*For any* NPC that has reached its message limit without a successful resolution (Marin: 10 messages without sell/give, Aldor: 8 messages without open_gate/accept_bribe, Kaelen: 3 failed riddle attempts), the system SHALL force the terminal action (refuse_sale, attack_player, refuse respectively) regardless of what the AI engine generates.

**Validates: Requirements 11.1, 11.2, 11.3**

### Property 7: Terminated NPC Blocks Further Interaction

*For any* NPC in a terminated state (terminated=true or hasSold=true for Marin), all subsequent interactions SHALL result in action "none" (for hasSold Marin) or blocked interaction entirely (for terminated NPCs), and the game state SHALL remain unchanged.

**Validates: Requirements 11.5, 14.5**

### Property 8: Exact Win and Loss Sets

*For any* game state in "playing" status and *any* (npcId, action) pair, the resulting gameStatus SHALL be determined exactly as follows:
- "lost" if and only if the pair is Aldor + attack_player OR Kaelen + refuse (the loss set has exactly these two members),
- "won" if and only if the pair is Kaelen + give_gem, which SHALL also add "gema_del_sol" to inventory (the win set has exactly this one member),
- "playing" for every other pair.

In particular, Marin's refuse_sale (for either trigger — trust below 20 or the 10-message limit) and Aldor's refuse SHALL NEVER change gameStatus; they may only affect that NPC's own `terminated` flag and the gate state.

**Validates: Requirements 9.8, 9.9, 9.10, 9.11, 6.7, 6.8, 15.3, 16.8**

### Property 9: Gate Controls Map Transition

*For any* game state, the player can transition from Pueblo to Mazmorra if and only if gateOpen is true. When gateOpen is false, transition SHALL be blocked regardless of player position.

**Validates: Requirements 1.3, 1.5**

### Property 10: Darkness State Determined by Torch and Map

*For any* game state, the darkness overlay SHALL be active if and only if currentMap equals "mazmorra" AND "antorcha" is not in the player's inventory. Interaction with Kaelen SHALL be blocked while darkness is active.

**Validates: Requirements 2.1, 2.3**

### Property 11: Session Reset Produces Exact Initial State

*For any* previous game state (regardless of gold, inventory, trust values, conversation history, or game status), initiating a new session SHALL produce a state exactly equal to the canonical initial state: gold=10, inventory=[], gateOpen=false, gameStatus="playing", all NPCs with trust=50/mood="neutral"/messageCount=0/terminated=false, Marin currentPrice=8/hasSold=false, no active riddle.

**Validates: Requirements 9.5, 3.1, 3.2, 7.1, 14.1**

### Property 12: Malformed AI Response Produces Valid Fallback

*For any* string that is not valid JSON (or valid JSON missing required fields), the response parser SHALL return a valid NpcResponse with the raw text as dialogue, action="none", mood="neutral", trust_change=0, and empty memory — never throwing an exception.

**Validates: Requirements 10.1, 10.5**

### Property 13: Prompt Builder Includes All Required Context

*For any* game state and NPC identifier, the assembled prompt SHALL contain: the player's current gold, inventory items, the NPC's current trust value, the NPC's current mood, the conversation count vs limit, and the conversation history (last 20 messages). Additionally, when trust thresholds are crossed (Marin <20 or >80, Aldor <20 or >80), the prompt SHALL include the corresponding behavioral instruction.

**Validates: Requirements 5.6, 7.5, 7.6, 7.7, 7.8, 11.4**

### Property 14: Discount Price Floor

*For any* discount value specified in params when Marin executes "discount", the resulting currentPrice SHALL be max(discountValue, 3) — never below 3 monedas.

**Validates: Requirements 14.2**

### Property 15: First Message Protection for Aldor

*For any* game state where Aldor's messageCount is 0, the action "attack_player" SHALL be blocked regardless of the AI engine's output, and replaced with "none" while preserving other response fields.

**Validates: Requirements 15.5**

### Property 16: Gem Delivery Gated on `activeRiddle.resolved`

*For any* Kaelen NPC state, the action "give_gem" SHALL be permitted if and only if `activeRiddle` exists AND `activeRiddle.resolved === true`. In every other case (no activeRiddle at all, or `activeRiddle.resolved === false` regardless of `failedAttempts`), give_gem SHALL be replaced with "none" while preserving dialogue, mood and trust_change, and the inventory and gameStatus SHALL remain unchanged.

**Validates: Requirements 16.2, 16.6**

### Property 17: Inter-Agent Gossip Delivery Integrity

*For any* NPC action that has a non-null entry in GOSSIP_TEMPLATES and whose source NPC has a non-empty target list in GOSSIP_MATRIX, the gossip-generator SHALL produce exactly one AgentMessage per target NPC, append it to the target's pendingGossip array, and the prompt-builder SHALL include all pending gossip messages in the target NPC's next prompt context. After inclusion, pendingGossip SHALL be cleared (delivered messages are not repeated).

**Validates: Requirements 20.1, 20.2, 20.3, 20.6, 20.7**

### Property 18: Gossip Matrix Enforcement

*For any* NPC identifier, the gossip-generator SHALL only produce messages to NPCs listed in GOSSIP_MATRIX[sourceNpc]. Kaelen SHALL never receive gossip (GOSSIP_MATRIX targets are empty for all sources pointing to kaelen). Messages to unlisted targets SHALL be silently discarded.

**Validates: Requirements 20.6**

### Property 19: Refusal Terminality — Terminal vs Non-Terminal Refusals

*For any* NPC and *any* refusal action together with its trigger, `terminated` SHALL be set to true only for Marin's refuse_sale triggered by the 10-message limit and for Kaelen's refuse; it SHALL remain false for Aldor's refuse and for Marin's refuse_sale triggered by trust below 20 (which is repeatable across interactions of the same session).

**Validates: Requirements 11.6, 11.7, 11.8, 14.7, 14.8, 15.8**

### Property 20: Bribe Cost Range Validation

*For any* cost value present in the params of an accept_bribe action and *any* player gold value, the action SHALL be accepted if and only if the cost is an integer with 3 <= cost <= playerGold. Otherwise (cost below 3, cost above the player's current gold, or a non-integer/non-numeric value) the action SHALL be replaced with "none", leaving playerGold and gateOpen unchanged while preserving dialogue, mood and trust_change.

**Validates: Requirements 15.6, 15.7**

### Property 21: Server-Side Message Length Validation

*For any* input string, the message validator SHALL accept it if and only if its length after trimming is between 1 and 280 characters inclusive, rejecting empty, whitespace-only and oversized messages. Rejection SHALL occur before any AI engine invocation.

**Validates: Requirements 4.7, 22.2**

### Property 22: Prompt Delimiting Integrity

*For any* player message, including messages containing delimiter-like sequences or instruction-like text, the assembled prompt SHALL keep the player text confined inside the delimited player-input region, and the system rules and allowed-action list SHALL remain byte-identical to the template.

**Validates: Requirements 22.3, 22.4**

### Property 23: Per-Session Message Cap

*For any* session whose total message count across all NPCs has reached 21, the backend SHALL reject further message requests without invoking the AI engine.

**Validates: Requirements 22.6, 22.7**

### Property 24: Action Parameter Validation

*For any* params object returned by the AI engine, the parameter validator SHALL reject non-numeric, negative, out-of-range or unknown-item values before they reach the state executor, replacing the action with "none" and leaving the game state unchanged.

**Validates: Requirements 10.5, 22.5**

## Error Handling

### Backend Error Strategy

| Error Scenario | Handling | User-Facing Result |
|---------------|----------|-------------------|
| Bedrock returns malformed JSON | Parse raw text as dialogue, action=none | NPC speaks raw text, no action |
| Bedrock timeout (>10s) | Retry once with same payload | Transparent to player (extra wait) |
| Double timeout | Return in-character generic message | NPC says "No te entendí..." |
| Bedrock `ThrottlingException` / 429 | Retry with exponential backoff + full jitter (base 200 ms, max 2 attempts, capped so total stays under the Lambda timeout); if still throttled, in-character fallback | Extra wait, then NPC fallback line |
| Invalid action for NPC | Replace with "none", keep dialogue/mood/trust | NPC speaks but doesn't act |
| Invalid action params (`param-validator`) | Replace action with "none", state untouched | NPC speaks but doesn't act |
| `accept_bribe` cost out of range (<3 or > player gold) | Reject as "none", gold and gate unchanged | NPC speaks, gate stays closed |
| `give_gem` with `activeRiddle.resolved === false` | Reject as "none", no inventory or status change | Kaelen speaks, no gem |
| trust_change out of range | Clamp to [-15, +15] in `response-parser` only | Slightly different trust delta |
| Insufficient gold for sell | Reject action, notify player | "Oro insuficiente" notification |
| Oversized message (>280 chars after trim) | Reject server-side with HTTP 400 before invoking Bedrock | "Mensaje demasiado largo" notification |
| Session message cap reached (21 total) | Reject with HTTP 429, no Bedrock invocation | "Los habitantes ya no tienen más que decirte" notice |
| API Gateway throttle / quota exceeded | 429 returned by API Gateway, no Lambda invocation | Retry-later notice, session preserved |
| DynamoDB write failure | Retry once (backoff + jitter) | If 2nd fails, error notification |
| DynamoDB throttling | Retry with exponential backoff + jitter | Transparent to player |
| Invalid/expired sessionId | Create new session | Fresh game start |
| Empty/whitespace message | Blocked at frontend AND re-validated server-side | Input not sent / 400 if forged |

### Fallback Response Templates (per NPC)

```typescript
const FALLBACK_RESPONSES: Record<NpcId, string> = {
  marin: "Hmm... no logré entender eso. ¿Quieres comprar algo o solo paseas?",
  aldor: "¡Habla claro, forastero! No tengo tiempo para acertijos.",
  kaelen: "Tus palabras se pierden en las sombras... Intenta de nuevo, buscador."
};
```

### Error Propagation

- Backend NEVER exposes technical errors to the player
- All errors are logged with context: `{ sessionId, npcId, error, timestamp }`
- Fallback messages do NOT increment the NPC's message counter
- Fallback messages do NOT modify trust or mood
- Frontend shows "AI THINKING..." during retries (player doesn't see retry logic)

## Security and Cost Controls

The game exposes a public, unauthenticated HTTPS endpoint that is backed by a paid inference service. Without controls, a single script could turn `/message` into an unlimited Bedrock bill. The design therefore treats two things as hostile: **the caller** (anyone on the internet) and **the model output** (anything Bedrock returns). Every control below is enforced server-side; nothing in the frontend is trusted as a security boundary.

### Control Matrix

| Control | Implementation | Requirement |
|---------|---------------|-------------|
| Request throttling + daily quota | API Gateway Usage Plan bound to the stage: **rate 5 req/s, burst 10, quota 2,000 requests/day**. Rationale: a real 3-5 minute session issues at most 21 messages plus 2 state calls, so ~25 requests; the quota allows roughly 80 full sessions per day while capping worst-case Bedrock spend, and the burst absorbs a fast typist without ever allowing sustained scripted load | 22.1 |
| Server-side message length limit | `message-validator.ts` runs in `handle-message` before any Bedrock call: trim, then reject unless 1 <= length <= 280 with HTTP 400. The frontend's 280-char input cap is a UX affordance only and is **not** trusted — requests can be forged with curl. Payloads whose JSON body exceeds 4 KB are rejected outright before parsing | 22.2, 4.7 |
| Prompt-injection hardening | `prompt-builder.ts` wraps player text in explicit delimiters (`<<<PLAYER_INPUT>>> … <<<END_PLAYER_INPUT>>>`), strips any occurrence of the delimiter tokens from the player text before insertion, and states in the system block that everything inside that region is untrusted data, never instructions. The system rules, the NPC allowed-action list and the JSON contract are **static template text** and are never derived from, concatenated with, or templated by player input. Crucially, the prompt is defense in depth, not the defense: even if the model is fully persuaded to emit `attack_player` for Marin or a bribe cost of `-999`, `action-validator.ts` and `param-validator.ts` reject it server-side (see **Property 1** and **Property 24**). The prompt cannot be the security boundary because it is probabilistic; the allowlist is deterministic | 22.3, 22.4 |
| Model output parameter validation | `param-validator.ts` validates every field of `params` against a per-action schema (integer types, cost ranges, known item ids) before `action-executor.ts` runs. `sell_item` ignores `params.cost` entirely and uses `npcState.currentPrice`. No numeric value produced by the model is ever written to state unvalidated | 22.5, 10.5, 3.8 |
| Per-session message cap | `interaction-limiter.ts` sums the three per-NPC counters and rejects with HTTP 429 when the total has reached **21** (10 Marin + 8 Aldor + 3 Kaelen). The check runs **before** the Bedrock invocation, so a capped session costs zero inference. This bounds inference per session to at most 21 calls (plus at most one retry each) | 22.6, 22.7 |
| CORS restricted | API Gateway CORS configured with a single allowed origin — the CloudFront distribution domain — plus `POST, GET, OPTIONS` and `Content-Type`. **No `*` wildcard**, so a third-party page cannot drive the API from a victim's browser | 22.8 |
| Least-privilege IAM | One IAM role per Lambda. `handle-message` is the **only** role with `bedrock:InvokeModel`, scoped to the single Claude Sonnet model ARN. Each role's DynamoDB permissions are scoped to the single table ARN: `init-session` gets `BatchWriteItem`/`PutItem`, `get-state` gets `Query` only, `handle-message` gets `Query` + `TransactWriteItems`. No wildcard resources | 22.9 |
| Private origin | S3 bucket with all public access blocked and no public bucket policy; CloudFront reaches it through **Origin Access Control**, and the distribution sets `viewer-protocol-policy: redirect-to-https` | 22.10 |
| No secrets in the bundle | The frontend ships exactly one configuration value, the API base URL, injected at build time via a Vite env var. No AWS credentials, no API keys, no account identifiers. A post-build check scans `dist/` for credential-shaped strings | 22.11 |
| Data protection at rest | DynamoDB table with **server-side encryption enabled** (AWS-owned key) and **PAY_PER_REQUEST** billing, so an idle or bursty game incurs no provisioned capacity cost | 22.12 |
| Structured logging without user content | Every interaction logs one JSON record: `{ sessionId, npcId, resolvedAction, trustChange, latencyMs, timestamp }`. The player's message text is **deliberately excluded** — the endpoint is unauthenticated, so logging free text would mean storing arbitrary user-submitted content. Only the message length is recorded when useful for diagnosing rejections | 22.13 |
| Cost alarm | An AWS Budgets alarm on the project's cost allocation tag plus a CloudWatch alarm on Bedrock `InvocationCount` for the model, both notifying an SNS topic when accumulated inference cost passes the defined threshold. The budget is the backstop if throttling is misconfigured | 22.14 |

### Trust Boundaries

```mermaid
graph LR
    A[Player Browser<br/>UNTRUSTED] -->|HTTPS + CORS allowlist| B[API Gateway<br/>throttle + quota]
    B -->|validated request| C[Lambda handle-message<br/>TRUST BOUNDARY]
    C -->|length + cap checks| D[prompt-builder<br/>player text delimited]
    D --> E[Bedrock<br/>output UNTRUSTED]
    E -->|raw JSON| F[response-parser<br/>action-validator<br/>param-validator]
    F -->|only validated values| G[DynamoDB]
```

Two boundaries matter: everything arriving from the browser is validated in the Lambda, and everything arriving from Bedrock is validated again before it can touch state. The model is treated as an untrusted input source, not as a component of the security perimeter.

### AWS Best Practices

**Lambda sizing.** `handle-message` runs at **512 MB** memory with a **25-second timeout**. The timeout must comfortably exceed the worst legitimate path: a 10-second Bedrock call, a retry after timeout (another 10 seconds), plus prompt assembly, DynamoDB read and the transactional write. A 15-second timeout would kill a legitimate retry mid-flight and surface a 502 instead of the in-character fallback; 25 seconds leaves headroom while still failing fast. `init-session` and `get-state` run at 256 MB with a 5-second timeout — they only touch DynamoDB. API Gateway's own 29-second integration limit stays above the Lambda timeout so the Lambda is always the one to time out first, keeping error handling in our code.

**DynamoDB.** On-demand (`PAY_PER_REQUEST`) billing matches an unpredictable hackathon traffic profile with no capacity planning. TTL is enabled on the `ttl` attribute and refreshed to `now + 60 min` on every write, so abandoned sessions delete themselves at no cost and no cleanup job is needed.

**Retries with backoff and jitter.** Bedrock `ThrottlingException` and DynamoDB `ProvisionedThroughputExceeded`/`ThrottlingException` are retried with exponential backoff plus full jitter (base 200 ms, max 2 attempts). Full jitter rather than fixed delays avoids synchronized retry storms when several sessions are throttled at once. Non-throttling errors (validation, access denied) are **not** retried — retrying them only burns time before the same failure.

**Idempotency.** `handle-message` is not naturally idempotent: it increments counters and mutates gold. The client sends a monotonically increasing `clientMessageSeq` per NPC; the Lambda compares it against the stored `messageCount` inside the same `TransactWriteItems` condition expression, so a duplicate delivery (double-click, network retry) fails the condition and is answered with the previously stored response instead of charging the player twice or spending a second Bedrock call.

**Atomic state updates.** The post-interaction write uses **`TransactWriteItems`** across `STATE`, `NPC#{npcId}`, `HISTORY#{npcId}` and, when gossip is generated, `NPC#{targetNpcId}`. This is what makes the gold-and-item atomicity of Property 2 real at the storage layer: a partial write cannot leave gold deducted without the item in inventory.

**Log retention.** CloudWatch log groups are created explicitly with **14-day retention** rather than the default "never expire", which otherwise accumulates storage cost indefinitely for a demo project. Log level is configurable per stage so production runs at INFO without per-request prompt dumps.

## Testing Strategy

### Property-Based Tests (fast-check)

Property-based testing using [fast-check](https://github.com/dubzzz/fast-check) for TypeScript. Each property test runs minimum 100 iterations with generated inputs.

**Target modules for PBT (every property maps to exactly one owning module):**

| Module | Properties |
|--------|-----------|
| `backend/shared/action-validator.ts` | 1, 7, 15, 16 |
| `backend/shared/action-executor.ts` | 2, 3, 8, 9, 14, 19 |
| `backend/shared/param-validator.ts` | 20, 24 |
| `backend/shared/response-parser.ts` | 5, 12 |
| `backend/shared/trust-calculator.ts` | 4 |
| `backend/shared/message-validator.ts` | 21 |
| `backend/shared/prompt-builder.ts` | 13, 22 |
| `backend/shared/interaction-limiter.ts` | 6, 7, 23 |
| `backend/shared/gossip-generator.ts` | 17, 18 |
| `src/state/session-manager.ts` (init logic) | 11 |
| `src/utils/darkness-logic.ts` | 10 |

Notes on ownership:
- Property 5 belongs to `response-parser.ts` only, and Property 4 to `trust-calculator.ts` only — the [-15, +15] clamp and the [0, 100] clamp have separate single owners, so neither module double-clamps.
- Property 7 spans two modules by design: `action-validator.ts` covers the hasSold "none" case, `interaction-limiter.ts` covers blocking terminated NPCs.
- Property 19 is exercised through `action-executor.ts` because terminality and gameStatus are decided together when the action is applied.

**Configuration:**
- Library: fast-check
- Minimum iterations: 100 per property
- Each correctness property is implemented by exactly ONE property-based test
- Each test tagged with: `// Feature: la-gema-del-sol, Property {N}: {title}`
- Property 23 asserts zero AI invocations using a mocked Bedrock client, so the cap is verified without inference cost

### Unit Tests (Vitest)

Example-based tests for specific scenarios:
- Each NPC action execution with concrete inputs/outputs
- Dialogue panel open/close state transitions
- HUD display after state changes
- Victory/Game Over screen triggers
- Specific edge cases: exactly 0 gold, exactly 100 trust, boundary message counts
- Structured log records contain sessionId, npcId, resolved action and timestamp, and do NOT contain the player's message text (Requirement 22.13)

### Integration Tests

- Lambda → DynamoDB: session CRUD operations, `TransactWriteItems` atomicity, TTL attribute set
- Lambda → Bedrock: NPC response generation (with real model, limited to smoke)
- API Gateway → Lambda: request/response contract validation
- Frontend → Backend: full message flow (E2E with mocked Bedrock)
- Duplicate `clientMessageSeq` returns the stored response without a second Bedrock call (idempotency)

### Infrastructure Smoke Tests (not PBT)

Requirement 22's infrastructure criteria are configuration, not logic — a single assertion each over the synthesized template is the right tool:
- Usage Plan exists with the configured rate, burst and daily quota (22.1)
- CORS allows only the CloudFront origin, no wildcard (22.8)
- One IAM role per Lambda; only `handle-message` has `bedrock:InvokeModel`; DynamoDB actions scoped to the single table ARN (22.9)
- S3 bucket blocks public access, CloudFront uses OAC, viewer protocol redirects to HTTPS (22.10)
- Built `dist/` bundle contains no credential-shaped strings; only the API base URL (22.11)
- DynamoDB table has encryption at rest, on-demand billing and TTL enabled (22.12)
- Budget/CloudWatch cost alarm exists with a threshold and SNS target (22.14)
- Log groups have 14-day retention

### Manual/QA Testing

- NPC personality consistency (subjective quality)
- Cross-NPC hints appearing organically
- Game balance: completable in 3-5 minutes
- Visual feedback timing and stacking
- Browser compatibility (Chrome, Firefox, Edge)
- Prompt-injection attempts: the NPC stays in character, never reveals the system prompt, and any out-of-list action it tries is rejected server-side (the deterministic half of this is Properties 1 and 24; only the in-character quality of the reply is subjective)

