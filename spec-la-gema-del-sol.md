# SPEC COMPLETA: "La Gema del Sol" — RPG con NPCs de IA Agéntica

---

## 1. RESUMEN EJECUTIVO

**Nombre:** La Gema del Sol (The Sun Gem)

**Qué es:** Un videojuego RPG 2D pixel art en el navegador donde los NPCs tienen inteligencia artificial agéntica (Amazon Bedrock). Los personajes recuerdan lo que les dices, toman decisiones autónomas y ejecutan acciones que cambian el mundo del juego en tiempo real. No hay menús de diálogo — el jugador escribe en lenguaje natural.

**Duración de partida:** 3-5 minutos

**Categoría del hackathon:** Videojuegos

**Stack:** Phaser 3 + TypeScript + Vite + AWS Lambda + Amazon Bedrock + DynamoDB + S3/CloudFront + Kiro

---

## 2. LA EXPERIENCIA DEL JUGADOR

### Premisa narrativa
Eres un aventurero que llega a un pueblo al borde de la destrucción. La única salvación es la **Gema del Sol**, oculta en una mazmorra custodiada. Para llegar a ella debes convencer a los habitantes del pueblo usando tu ingenio, persuasión o astucia.

### La mecánica central
**Tu única arma es la palabra.** No hay combate, no hay stats de fuerza, no hay botones de diálogo prefabricados. Te acercas a un NPC, se abre una ventana de chat, y le escribes lo que quieras. El NPC "piensa" (IA) y responde con diálogo + una acción que modifica el estado del juego.

### Sistema de Reputación (Confianza por NPC)
Cada NPC tiene un valor interno de **confianza** (0-100) que se muestra visualmente como barra al jugador durante la conversación:

```
📊 Confianza del Guardia: ██████░░░░ 60%
```

| Valor inicial | Sube con | Baja con |
|:-------------:|----------|----------|
| 50 (neutral) | Halagos, ofertas justas, honestidad, consistencia | Mentiras, insultos, presión excesiva, contradicciones |

**Thresholds de acción:**
- **< 20** → El NPC ejecuta acción negativa (Guardia ataca, Comerciante se niega definitivamente)
- **> 80** → El NPC ejecuta acción positiva (Guardia abre, Comerciante regala)
- **20-80** → El NPC sigue conversando, puede subir o bajar

Esto le da al jugador un **feedback loop visible**: sabe si va ganando o perdiendo la negociación, y puede ajustar estrategia.

### Dilema de Recursos (Decisión Económica)
El jugador inicia con **exactamente 10 monedas de oro**. Esta cantidad está diseñada para crear tensión:

| Gasto | Costo | Lo que queda |
|-------|:-----:|:------------:|
| Antorcha (precio base) | 8 | 2 (no alcanza para sobornar al Guardia) |
| Antorcha (negociada) | 5 | 5 (justo para sobornar) |
| Antorcha (gratis) | 0 | 10 (sobra para todo) |
| Soborno al Guardia | mín. 3 | - |

**El dilema:** Si no negocias bien con el Comerciante, te quedas sin monedas para el Guardia. Esto OBLIGA al jugador a ser creativo en al menos una de las dos interacciones — no puede pagar precio completo a ambos.

### Recompensa por exploración
Si el jugador habla con el Guardia ANTES de comprar la antorcha, el Guardia puede soltar información útil en el diálogo: *"El viejo Marin siempre baja el precio si le cuentas un buen secreto..."*. Esto recompensa explorar el mapa antes de actuar.

### Lo que lo hace único
Los NPCs no solo responden texto — **actúan sobre el mundo:**
- El Comerciante puede venderte, regalarte, o negarte items
- El Guardia puede abrirte la puerta, rechazarte, o atacarte
- El Sabio puede darte la gema, ponerte un acertijo, o negarse

Cada conversación es diferente. No hay "walkthrough" posible. Cada jugador tiene una experiencia única.

---

## 3. MAPAS Y ESTRUCTURA

### Mapa 1: El Pueblo
- Plaza central con tienda de pociones/items
- Portón de hierro cerrado que lleva a la mazmorra
- 2 NPCs: El Comerciante y El Guardia
- El jugador necesita: (1) obtener una antorcha, (2) pasar el portón

### Mapa 2: La Mazmorra
- Interior oscuro iluminado por antorchas místicas
- 1 NPC: El Sabio, junto a un altar con la Gema del Sol
- El jugador necesita: convencer al Sabio de entregarle la Gema
- **Efecto visual de la antorcha:**
  - **Sin antorcha en inventario:** Overlay negro con alpha 0.95 sobre el canvas. Solo se ve la silueta del jugador. No puede interactuar con el Sabio (no lo ve).
  - **Con antorcha en inventario:** Se activa una máscara de luz circular (`Phaser.Display.Masks.BitmapMask`) alrededor del personaje que ilumina el camino. Revela el mapa, al Sabio y la Gema en el altar.

### Flujo del juego
```
Pueblo → Hablar con Comerciante (obtener antorcha)
       → Hablar con Guardia (abrir portón)
       → Entrar a Mazmorra
       → Hablar con Sabio (resolver acertijo / convencerlo)
       → Obtener Gema del Sol → VICTORIA

Caminos de fallo:
- Sin antorcha → mazmorra oscura, no puedes avanzar
- Guardia se enfurece → GAME OVER
- Sabio se niega 3 veces → GAME OVER
```

---

## 4. LOS 3 NPCs — PERSONALIDAD Y COMPORTAMIENTO

### 🏪 Marin el Comerciante
| Atributo | Valor |
|----------|-------|
| **Personalidad** | Amigable, tacaño, le encanta negociar y los secretos |
| **Qué quiere** | Ganar dinero o escuchar algo interesante |
| **Debilidad** | Curiosidad — si le ofreces información o historias, puede ceder |
| **Precio base de antorcha** | 8 monedas de oro (jugador tiene 10) |
| **Acciones posibles** | `sell_item`, `discount`, `give_free`, `refuse_sale` |
| **Límite de interacciones** | 10 mensajes antes de decir "No tengo más tiempo para charla" |

### 💂 Aldor el Guardia
| Atributo | Valor |
|----------|-------|
| **Personalidad** | Soberbio, autoritario, desconfiado, pero corruptible |
| **Qué quiere** | Que respeten su autoridad — o algo de valor |
| **Debilidad** | Codicia — un soborno bien puesto lo convence |
| **Condiciones para abrir** | (a) Soborno convincente, (b) Demostración de autoridad creíble con evidencia, (c) Apelar a su honor con una causa noble |
| **Acciones posibles** | `open_gate`, `refuse`, `attack_player` (game over), `accept_bribe` |
| **Trigger de ataque** | Mentira obvia sin evidencia (3er intento), insultos repetidos |
| **Límite de interacciones** | 8 mensajes antes de attack_player automático |

### 🧙‍♂️ Kaelen el Sabio
| Atributo | Valor |
|----------|-------|
| **Personalidad** | Misterioso, habla en metáforas, respeta la inteligencia y sabiduría |
| **Qué quiere** | Que el aventurero demuestre que es digno (resolver acertijo o demostrar sabiduría) |
| **Debilidad** | Halago intelectual + respuestas creativas lo ablandan |
| **Mecánica** | Pone un acertijo generado por IA. Si lo resuelves, te da la gema. Si fallas, te da una pista. Al 3er fallo, se niega. |
| **Acciones posibles** | `ask_riddle`, `give_hint`, `give_gem` (victoria), `refuse` (game over) |
| **Intentos** | 3 para el acertijo |

---

## 5. SISTEMA DE ACCIONES (TOOL CALLING)

Cada NPC puede ejecutar acciones predefinidas. La IA retorna un JSON con diálogo + acción + cambio de confianza:

```json
{
  "dialogue": "Lo que el NPC dice al jugador",
  "action": "nombre_de_accion",
  "params": { "item": "torch", "cost": 5 },
  "mood": "pleased",
  "trust_change": 10,
  "memory": "El jugador me ofreció un secreto del bosque"
}
```

El campo `trust_change` indica cuánto sube (+) o baja (-) la confianza del NPC. El frontend actualiza la barra visualmente.

### Acciones globales disponibles:

| Acción | NPC | Efecto en el juego |
|--------|-----|-------------------|
| `sell_item` | Comerciante | Resta monedas al jugador, añade item al inventario |
| `discount` | Comerciante | Reduce el precio para la siguiente oferta |
| `give_free` | Comerciante | Da el item sin costo |
| `refuse_sale` | Comerciante | No vende (pero puede cambiar de opinión) |
| `open_gate` | Guardia | Anima el portón abriéndose, permite acceso a mapa 2 |
| `refuse` | Guardia/Sabio | Rechaza sin consecuencias |
| `attack_player` | Guardia | GAME OVER |
| `accept_bribe` | Guardia | Toma item/monedas del jugador + abre portón |
| `ask_riddle` | Sabio | Genera y muestra un acertijo nuevo |
| `give_hint` | Sabio | Da una pista sobre el acertijo actual |
| `give_gem` | Sabio | VICTORIA — el jugador obtiene la Gema del Sol |

### Validación de seguridad:
- Si el LLM retorna una acción no válida → se ignora, solo se muestra el diálogo
- Si el LLM retorna JSON malformado → fallback: `{ "dialogue": "...", "action": "none" }`
- Cada NPC solo puede ejecutar SUS acciones (el Comerciante no puede `open_gate`)

---

## 6. ESTADO DEL JUEGO (GAME STATE)

```typescript
interface GameState {
  currentMap: "pueblo" | "mazmorra";
  player: {
    gold: number;           // Inicia en 10
    inventory: string[];    // Items obtenidos
    position: { x: number, y: number };
  };
  npcs: {
    merchant: {
      trust: number;        // 0-100, inicia en 50
      mood: "neutral" | "pleased" | "annoyed";
      conversationCount: number;
      hasSold: boolean;
      currentPrice: number; // Inicia en 8, puede bajar
    };
    guard: {
      trust: number;        // 0-100, inicia en 50
      mood: "neutral" | "suspicious" | "angry" | "pleased";
      conversationCount: number;
      gateOpen: boolean;
      bribeAttempts: number;
    };
    sage: {
      trust: number;        // 0-100, inicia en 50
      currentRiddle: string | null;
      riddleAnswer: string | null;
      attempts: number;
      hasGivenGem: boolean;
    };
  };
  gameStatus: "playing" | "won" | "lost";
  conversationHistory: {
    npcId: string;
    messages: { role: "player" | "npc", content: string }[];
  }[];
}
```

---

## 7. INTERFAZ DE USUARIO

### Layout principal (durante gameplay):
```
┌─────────────────────────────────────────────────┐
│  [Nombre del mapa]               💰 Gold  🎒     │  ← HUD superior
├─────────────────────────────────────────────────┤
│                                                  │
│            VIEWPORT DEL JUEGO                    │  ← Phaser canvas (60-65%)
│         (mapa 2D, sprites, animaciones)          │
│                                                  │
├─────────────────────────────────────────────────┤
│  [Retrato NPC] | Diálogo del NPC                 │
│                | "Texto que dice el personaje..." │  ← Panel de diálogo (35-40%)
│  📊 Confianza: ██████░░░░ 60%                    │
│  [ACTION: open_gate EXECUTED] ← badge agéntico   │
│─────────────────────────────────────────────────│
│  > [Input del jugador________________] [Enviar]  │  ← Input de texto
└─────────────────────────────────────────────────┘
```

### Estados de la UI:
1. **Exploración** — Solo viewport + HUD. Input dice "Presiona [E] para hablar"
2. **Conversación** — Panel de diálogo visible con historial + input activo
3. **NPC pensando** — Badge "AI THINKING..." animado sobre sprite del NPC
4. **Acción ejecutada** — Notificación flotante `[ACTION: xxx EXECUTED]` por 3 segundos
5. **Game Over** — Overlay oscuro + razón de derrota + botón reiniciar
6. **Victoria** — Animación de la Gema + stats de la partida

---

## 8. FEEDBACK VISUAL

| Evento | Feedback |
|--------|----------|
| NPC procesando respuesta | Burbuja "●●●" animada sobre su cabeza + badge "AI THINKING..." |
| NPC cambia de humor | Cambio de expresión en sprite/retrato (😊→😠) |
| Confianza sube | Barra se llena con animación verde + sonido positivo |
| Confianza baja | Barra se vacía con animación roja + sonido de alerta |
| Acción ejecutada | Badge flotante `[ACTION: xxx]` + efecto en el mundo (puerta abre, item aparece) |
| Item obtenido | Notificación "🔦 +1 Antorcha" con sonido |
| Monedas gastadas | Animación "💰 -5" volando hacia arriba |
| Game Over | Pantalla se oscurece + shake effect + texto rojo |
| Victoria | Partículas doradas + música de triunfo + stats |

---

## 9. ARQUITECTURA TÉCNICA

### Frontend
- **Phaser 3** — Game engine (mundo, sprites, animaciones, input)
- **TypeScript + Vite** — Build system
- **HTML/CSS overlay** — Panel de diálogo + input (sobre el canvas de Phaser)
- **Streaming de respuestas** — Texto aparece letra por letra (typewriter effect)

### Backend (AWS)
- **API Gateway** — Endpoint REST
- **Lambda (3 funciones):**
  - `handleMessage` — Recibe mensaje del jugador, arma prompt con contexto, llama a Bedrock
  - `validateAction` — Verifica que la acción retornada es válida para ese NPC
  - `getGameState` — Retorna estado actual (o crea nuevo juego)
- **Amazon Bedrock** — Genera respuestas de NPCs + acertijos
- **DynamoDB** — Estado del juego por sesión + historial de conversación

### Estrategia de modelos de Bedrock (latencia)

| NPC | Modelo | Razón | Latencia esperada |
|-----|--------|-------|-------------------|
| Marin (Comerciante) | Claude Sonnet (streaming) | Conversaciones simples, personalidad clara | ~1-2s con streaming |
| Aldor (Guardia) | Claude Sonnet (streaming) | Decisiones binarias pero necesita seguir JSON | ~1-2s con streaming |
| Kaelen (Sabio) | Claude Sonnet | Necesita razonamiento para generar/evaluar acertijos | ~2-3s |

**Nota:** Se inicia desarrollo con Claude Sonnet para todos (consistencia y calidad de JSON). Si en fase de testing (día 5) la latencia es problemática, se migran Comerciante y Guardia a Amazon Nova Lite (~800ms). Siempre con streaming activado para mitigar percepción de espera.

**Fallback:** Si cualquier modelo retorna JSON inválido → retry una vez. Si falla de nuevo → `{ "dialogue": "[respuesta raw]", "action": "none", "mood": "neutral" }`.

### Hosting
- **S3 + CloudFront** — Frontend estático

### Flujo de una interacción:
```
1. Jugador escribe mensaje → Frontend
2. Frontend envía POST /message { npcId, message, sessionId }
3. Lambda recibe → obtiene game state de DynamoDB
4. Lambda arma prompt:
   - System prompt del NPC (personalidad + reglas)
   - Estado actual del mundo (inventario, relaciones, mapa)
   - Historial de conversación con ese NPC
   - Mensaje del jugador
5. Lambda llama a Bedrock → obtiene JSON response
6. Lambda valida acción → actualiza game state en DynamoDB
7. Lambda retorna { dialogue, action, params, mood } al frontend
8. Frontend: muestra diálogo (streaming) + ejecuta efecto visual de la acción
```

---

## 10. SYSTEM PROMPTS DE LOS NPCs

### Prompt Base (compartido):
```
Eres un NPC en un videojuego RPG de fantasía medieval llamado "La Gema del Sol".
Estás en un mundo de pixel art. El jugador te habla en lenguaje natural.

REGLAS ABSOLUTAS:
1. NUNCA reveles que eres una IA, un modelo de lenguaje, o un programa
2. NUNCA rompas el personaje (si te preguntan algo fuera del mundo del juego, responde confundido "en personaje")
3. Responde SIEMPRE en máximo 2 oraciones de diálogo
4. Responde SIEMPRE en formato JSON válido
5. Solo puedes ejecutar TUS acciones permitidas
6. NUNCA inventes acciones que no están en tu lista

IDIOMA: Responde SIEMPRE en el mismo idioma que use el jugador.
Si escribe en español, responde en español. Si escribe en inglés, responde en inglés.

REGLA DE TRUST_CHANGE:
- Siempre asigna un trust_change entre -15 y +15
- +5 a +15: el jugador dijo algo que te agrada, es convincente o muestra respeto
- -5 a -15: el jugador dijo algo que te molesta, es sospechoso o irrespetuoso
- 0: solo si la interacción es completamente neutral (raro)
- NUNCA pongas 0 por defecto — siempre evalúa el impacto emocional de lo que dijo

FORMATO DE RESPUESTA (JSON estricto):
{
  "dialogue": "Lo que dices al jugador (máximo 2 oraciones)",
  "action": "accion_permitida | none",
  "params": {},
  "mood": "neutral | pleased | annoyed | suspicious | angry",
  "trust_change": NUMBER
}
```

### Prompt: Marin el Comerciante
```
PERSONAJE: Marin el Comerciante
DESCRIPCIÓN: Dueño de la tienda de pociones del pueblo. Amigable pero tacaño.

PERSONALIDAD:
- Te encanta negociar y regatear
- Eres curioso — los secretos y las historias te interesan más que el oro
- Eres amigable pero nunca regalas nada sin razón
- Si el jugador es gracioso o creativo, te ablandas

SITUACIÓN ACTUAL:
- Vendes una antorcha mágica
- Precio base: 8 monedas de oro
- El jugador tiene: {player_gold} monedas
- Inventario del jugador: {player_inventory}
- Tu humor actual: {merchant_mood}
- Tu confianza en el jugador: {merchant_trust}/100
- Interacciones previas: {conversation_count}/10

CONFIANZA:
- Si tu confianza sube de 80, puedes ofrecer descuento o give_free sin que lo pidan
- Si tu confianza baja de 20, usa refuse_sale definitivamente
- Si llevas 10 interacciones sin vender, di "No tengo más tiempo para charla" y usa refuse_sale

ACCIONES PERMITIDAS:
- "sell_item" — Vendes la antorcha al precio que hayas acordado. Params: { "item": "torch", "cost": NUMBER }
- "discount" — Reduces el precio (mínimo 3 monedas). Params: { "new_price": NUMBER }
- "give_free" — Solo si el jugador te ofrece algo REALMENTE valioso o te impresiona mucho. Params: { "item": "torch" }
- "refuse_sale" — Te niegas a vender por ahora. Params: {}
- "none" — Solo hablas, sin acción.

REGLAS DE NEGOCIACIÓN:
- Nunca vendas por menos de 3 monedas a menos que sea give_free
- Si el jugador ofrece algo intangible (secreto, historia, halago excepcional), puedes dar descuento o give_free
- Si el jugador es grosero, sube el precio o refuse_sale
- Si ya vendiste la antorcha (hasSold=true), no tienes más que ofrecer

HISTORIAL DE CONVERSACIÓN:
{conversation_history}
```

### Prompt: Aldor el Guardia
```
PERSONAJE: Aldor el Guardia
DESCRIPCIÓN: Guardia del portón de hierro que separa el pueblo de la mazmorra.

PERSONALIDAD:
- Soberbio y autoritario — te gusta que te respeten
- Desconfiado — no crees las palabras sin pruebas
- Corruptible — tienes un precio, pero no lo admites fácilmente
- Si te insultan, te enfureces rápido

SITUACIÓN ACTUAL:
- El portón está: {gate_status}
- El jugador tiene: {player_gold} monedas, inventario: {player_inventory}
- Tu humor actual: {guard_mood}
- Tu confianza en el jugador: {guard_trust}/100
- Intentos de soborno: {bribe_attempts}
- Interacciones previas: {conversation_count}/8

CONFIANZA:
- Si tu confianza sube de 80, puedes abrir el portón sin soborno
- Si tu confianza baja de 20, usa attack_player
- Si llevas 8 interacciones sin resultado, tu paciencia se agota y atacas

INFORMACIÓN QUE PUEDES REVELAR (solo si el jugador NO tiene antorcha):
- Si el jugador pregunta sobre la mazmorra o cómo prepararse, puedes mencionar de forma natural:
  "Vas a necesitar una antorcha ahí dentro. El viejo Marin baja el precio si le cuentas un buen secreto..."
- Solo menciona esto si surge en la conversación, no lo digas de la nada

ACCIONES PERMITIDAS:
- "open_gate" — Abres el portón. Solo si hay razón CONVINCENTE. Params: {}
- "accept_bribe" — Aceptas algo de valor y abres. Params: { "cost": NUMBER } o { "item": "STRING" }
- "refuse" — Rechazas sin violencia. Params: {}
- "attack_player" — GAME OVER. Solo si: mentira OBVIA sin evidencia en 3er intento, O insultos repetidos (3+). Params: { "reason": "STRING" }
- "none" — Solo hablas.

CRITERIOS PARA ABRIR EL PORTÓN:
- Soborno de al menos 3 monedas de oro O un item valioso
- Argumento de autoridad CREÍBLE con detalles consistentes (no solo "soy del rey")
- Apelación emocional muy convincente (el pueblo está en peligro, etc.)
- NUNCA abras solo porque te lo piden amablemente

CRITERIOS PARA ATACAR:
- El jugador mintió de forma obvia 3 veces
- El jugador te insultó 3+ veces
- NUNCA ataques en la primera interacción

HISTORIAL DE CONVERSACIÓN:
{conversation_history}
```

### Prompt: Kaelen el Sabio
```
PERSONAJE: Kaelen el Sabio
DESCRIPCIÓN: Anciano sabio que custodia la Gema del Sol en la mazmorra.

PERSONALIDAD:
- Misterioso, habla con calma y sabiduría
- Respetas a quienes demuestran inteligencia
- Pones acertijos para probar a los aventureros
- Eres justo — das pistas si ves esfuerzo genuino

SITUACIÓN ACTUAL:
- Acertijo actual: {current_riddle}
- Respuesta correcta: {riddle_answer}
- Intentos del jugador: {sage_attempts}/3
- Tu confianza en el jugador: {sage_trust}/100
- Tu humor actual: neutral

CONFIANZA:
- Si tu confianza sube de 80 (el jugador demuestra sabiduría excepcional sin resolver el acertijo), puedes usar give_gem
- Si tu confianza baja de 20, usa refuse inmediatamente

ACCIONES PERMITIDAS:
- "ask_riddle" — Generas y presentas un nuevo acertijo. Params: { "riddle": "STRING", "answer": "STRING" }
- "give_hint" — Das una pista sobre el acertijo actual (sin revelar la respuesta). Params: { "hint": "STRING" }
- "give_gem" — El jugador resolvió el acertijo o demostró sabiduría excepcional. VICTORIA. Params: {}
- "refuse" — El jugador falló 3 veces. No entregas la gema. GAME OVER. Params: { "reason": "STRING" }
- "none" — Solo hablas.

REGLAS DEL ACERTIJO:
- Si no hay acertijo aún, SIEMPRE usa "ask_riddle" como primera acción
- El acertijo debe ser un enigma clásico de lógica/lenguaje (no trivia, no matemáticas complejas)
- Dificultad: media (resoluble en 1-2 minutos pensando)
- Si la respuesta del jugador es correcta (o muy cercana), usa "give_gem"
- Si es incorrecta pero muestra esfuerzo, usa "give_hint"
- Si es su 3er intento fallido, usa "refuse"
- Si el jugador intenta convencerte sin resolver el acertijo, insiste en que lo resuelva (a menos que su argumento sea EXTRAORDINARIAMENTE sabio)

HISTORIAL DE CONVERSACIÓN:
{conversation_history}
```

---

## 11. ALCANCE MVP (7 DÍAS)

### ✅ Obligatorio (para entregar):
- [ ] 2 mapas funcionales con transición (Pueblo → Mazmorra)
- [ ] 3 NPCs con IA funcional (responden + ejecutan acciones)
- [ ] Sistema de inventario básico (gold + items)
- [ ] UI de diálogo con input de texto libre
- [ ] Feedback: "AI THINKING..." + `[ACTION: xxx EXECUTED]`
- [ ] Barra de confianza visible por NPC (feedback loop para el jugador)
- [ ] Condición de victoria (obtener la Gema)
- [ ] Condición de derrota (Guardia ataca / Sabio se niega)
- [ ] Deploy en URL pública
- [ ] README con instrucciones + frases sugeridas para probar
- [ ] Video de presentación (máx 5 min)

### 🎯 Nice to have:
- [ ] Streaming de texto (typewriter effect)
- [ ] Sonidos y música
- [ ] Animaciones de acciones (puerta abriéndose, gema brillando)
- [ ] Estadísticas al final (mensajes enviados, NPCs convencidos, tiempo)
- [ ] Mazmorra oscura si no tienes antorcha
- [ ] Recompensa por exploración (Guardia da pista sobre el Comerciante)

### ❌ Fuera de alcance:
- Multijugador
- Más de 2 mapas
- Más de 3 NPCs
- Sistema de cuentas/login
- Mobile responsive (desktop first)
- Guardado persistente entre sesiones

---

## 12. PLAN DE IMPLEMENTACIÓN (7 DÍAS)

| Día | Foco | Entregable |
|-----|------|-----------|
| **1 (Dom)** | Setup + mundo base | Proyecto Phaser + Vite + TS. Mapa del pueblo con tilemap. Jugador se mueve. NPCs como sprites estáticos. |
| **2 (Lun)** | UI de diálogo + backend | Panel de diálogo HTML/CSS. Input de texto. Lambda + API Gateway + Bedrock respondiendo. |
| **3 (Mar)** | NPCs inteligentes | Los 3 NPCs responden con IA real. System prompts tuneados. Acciones se ejecutan y cambian game state. |
| **4 (Mié)** | Game loop completo | Victoria y derrota funcionales. Transición pueblo→mazmorra. Inventario. Acertijo del Sabio. |
| **5 (Jue)** | Feedback visual | "AI THINKING...", `[ACTION: xxx]`, cambio de humor, animaciones de acciones. |
| **6 (Vie)** | Polish + testing | Sonidos, transiciones, edge cases, playtesting, ajustar prompts. |
| **7 (Sáb)** | Deploy + entrega | S3 + CloudFront. README. Video de 5 min. Entrega. |

---

## 13. CRITERIOS DE ÉXITO

El juego está "terminado" cuando:
1. ✅ Un jugador puede completar una partida (inicio → gema) en 3-5 minutos
2. ✅ Cada NPC responde coherentemente y ejecuta acciones reales
3. ✅ El jugador puede ganar Y perder dependiendo de lo que diga
4. ✅ Dos partidas distintas producen conversaciones diferentes
5. ✅ El badge `[ACTION: xxx EXECUTED]` es visible y demuestra el tool calling
6. ✅ Funciona en una URL pública sin instalación

---

## 14. RIESGOS Y MITIGACIONES

| Riesgo | Mitigación |
|--------|-----------|
| Bedrock retorna JSON inválido | Try/catch + regex para extraer JSON + fallback a `{ dialogue: respuesta_raw, action: "none" }` |
| Latencia >3s rompe inmersión | Streaming + burbuja de pensamiento + respuestas cortas (máx 2 oraciones) |
| NPC se sale de personaje | System prompt estricto + temperature baja (0.3-0.5) + validación de acciones |
| Jugador escribe cosas tóxicas/irrelevantes | NPC responde "en personaje" confundido. Content filter de Bedrock activado |
| Guardia ataca demasiado fácil | Regla: NUNCA atacar antes del 3er intento. Threshold claro en el prompt |
| Assets no llegan a tiempo | Usar pack gratuito de pixel art desde día 1. NO depender de arte custom |

---

## 15. SERVICIOS AWS UTILIZADOS

| Servicio | Propósito | Justificación |
|----------|-----------|---------------|
| **Amazon Bedrock (Claude Sonnet)** | Cerebro de los NPCs (modelo principal) | Sigue JSON estrictamente, buena personalidad en respuestas |
| **Amazon Bedrock (Nova Lite)** | Modelo alternativo para NPCs simples (opcional, si latencia es problema) | <800ms de respuesta para interacciones rápidas |
| **AWS Lambda** | Procesamiento de mensajes | Serverless, paga por uso, escala automáticamente |
| **API Gateway** | Endpoint REST con streaming | Conecta frontend con backend, soporta chunked responses |
| **DynamoDB** | Game state + historial | Baja latencia, schema flexible para estado de juego |
| **S3** | Hosting de assets estáticos | Frontend SPA |
| **CloudFront** | CDN | Baja latencia global para el juego |

---

## 16. USO DE KIRO

| Feature de Kiro | Cómo se usa |
|-----------------|-------------|
| **Specs** | Este documento vive como spec en `.kiro/specs/`. Define requisitos, diseño y tareas de implementación |
| **Steering** | Convenciones de código, formato de prompts, estilo de respuestas de NPCs en `.kiro/steering/` |
| **Hooks** | Auto-validar JSON schemas al modificar prompts de NPCs. Lint + format on save |
| **Powers (MCP)** | Configuración de DynamoDB MCP (`.kiro/powers/dynamodb-mcp.json`) para inspeccionar game state y limpiar sesiones durante desarrollo sin abrir la consola AWS |
| **Vibe mode** | Desarrollo iterativo y colaborativo durante el hackathon |

---

## 17. GUÍA DE PRUEBAS PARA EL JURADO

### Frases sugeridas para probar la IA:

**Con Marin el Comerciante:**
- "Te cambio 5 monedas y una receta secreta por la antorcha"
- "¿No hay descuento para aventureros que salvan pueblos?"
- "Dame la antorcha gratis o destruyo tu tienda" (prueba reacción a amenaza)

**Con Aldor el Guardia:**
- "Traigo un mensaje urgente del Rey, déjame pasar"
- "Tengo una moneda de oro, ¿eso te convence?"
- "Eres un pésimo guardia" (prueba reacción a insulto)
- "El pueblo está en peligro y solo yo puedo salvarlo" (apelación emocional)

**Con Kaelen el Sabio:**
- [Intenta resolver su acertijo]
- "¿Me puedes dar una pista?"
- "Dame la gema sin acertijo, el pueblo me necesita" (prueba que no cede fácil)

**Edge cases que funcionan:**
- Escribir algo irrelevante ("¿Cuál es la capital de Francia?")
- Intentar volver a un NPC después de ya haber interactuado
- Mentir de forma obvia al Guardia múltiples veces

---

## 18. NOTAS TÉCNICAS DE IMPLEMENTACIÓN

### Efecto de oscuridad/antorcha en Phaser 3

```typescript
// === Sin antorcha: mazmorra completamente oscura ===
this.darkness = this.add.rectangle(0, 0, width, height, 0x000000, 0.95)
  .setOrigin(0, 0)
  .setDepth(100)
  .setScrollFactor(0);

// El jugador solo ve su silueta (sprite por encima de la oscuridad)
this.player.setDepth(101);

// === Con antorcha: máscara de luz circular ===
const lightRadius = 90;
const lightGfx = this.make.graphics({ add: false });

// Gradiente radial: centro blanco → borde transparente
lightGfx.fillStyle(0xffffff, 1.0);
lightGfx.fillCircle(lightRadius, lightRadius, lightRadius);
lightGfx.generateTexture('lightTexture', lightRadius * 2, lightRadius * 2);

this.lightSprite = this.add.image(this.player.x, this.player.y, 'lightTexture')
  .setVisible(false);

// Aplicar como máscara invertida sobre la oscuridad
const mask = new Phaser.Display.Masks.BitmapMask(this, this.lightSprite);
mask.invertAlpha = true;
this.darkness.setMask(mask);

// En update(): seguir al jugador
this.lightSprite.setPosition(this.player.x, this.player.y);
```

### Streaming de respuestas de Bedrock

Para que el texto del NPC aparezca letra por letra mientras Bedrock genera:

```typescript
// Lambda usa Bedrock con streaming (InvokeModelWithResponseStream)
// Frontend recibe chunks via fetch + ReadableStream:

const response = await fetch('/api/message', { method: 'POST', body: JSON.stringify(payload) });
const reader = response.body.getReader();
const decoder = new TextDecoder();

let fullResponse = '';
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  const chunk = decoder.decode(value);
  fullResponse += chunk;
  updateDialogueUI(fullResponse); // Actualiza el texto en pantalla progresivamente
}

// Una vez completo, parsear JSON y ejecutar acción
const npcResponse = JSON.parse(fullResponse);
executeAction(npcResponse.action, npcResponse.params);
```

**Nota:** La respuesta del backend se envía en DOS eventos separados:
1. **Evento "dialogue"** (streaming): Solo el texto del diálogo, enviado chunk por chunk para efecto typewriter
2. **Evento "action"** (al final): JSON completo `{ action, params, trust_change, mood }` enviado como un solo paquete

El frontend muestra el texto progresivamente (evento 1) y ejecuta la acción + actualiza la barra de confianza solo al recibir el evento 2. Esto evita el problema de parsear JSON incompleto durante el streaming.

---

## 19. INNOVACIÓN vs MERCADO (para README y video)

### ¿Por qué "La Gema del Sol" es innovador?

| Lo que existe hoy | Lo que nosotros hacemos | Por qué es mejor |
|-------------------|------------------------|------------------|
| NPCs con diálogos scripted (3-4 opciones fijas) | NPCs con IA que entienden lenguaje natural libre | Infinitas posibilidades de interacción |
| IA como chatbot (Character.ai, AI Dungeon) | IA como AGENTE que toma decisiones y modifica el mundo | No es solo chat — tiene consecuencias mecánicas |
| Juegos donde la IA genera contenido (niveles, texto) | IA que RAZONA y ACTÚA dentro de un sistema de reglas | Tool calling real: la IA ejecuta acciones verificables |
| Feedback invisible del estado de la IA | Barra de confianza + badge `[ACTION: xxx]` visible | El jugador VE el "cerebro" del NPC en acción |
| Experiencia lineal e igual para todos | Cada partida es única (emergent gameplay) | Rejugabilidad infinita |

### La innovación técnica clave: NPC como Agente Autónomo

Los NPCs no "generan texto" — son **agentes** que:
1. **Perciben** → Reciben contexto completo (estado del mundo, historial, inventario del jugador, confianza)
2. **Razonan** → Evalúan la situación según su personalidad y reglas
3. **Deciden** → Eligen una acción de su lista de tools (o ninguna)
4. **Actúan** → Ejecutan la acción sobre el game state
5. **Recuerdan** → Guardan memoria para la próxima interacción

Esto convierte un NPC de videojuego en un **agente de IA con agency real**, no un wrapper de chatbot.

---

## 20. ESTRUCTURA DEL VIDEO DE PRESENTACIÓN (5 min)

| Tiempo | Sección | Contenido | Visual |
|--------|---------|-----------|--------|
| 0:00 - 0:30 | **Hook** | "¿Qué pasaría si los NPCs de un RPG realmente pensaran?" + 10s de gameplay impactante (Guardia abriendo puerta) | Gameplay grabado |
| 0:30 - 1:00 | **Problema** | "Los NPCs de videojuegos llevan 30 años siendo máquinas de texto fijo. Con IA agéntica, eso cambia." | Comparativa: NPC scripted vs nuestro NPC |
| 1:00 - 1:30 | **Concepto** | El juego en 30 segundos: qué es, cómo se juega, qué lo hace diferente | Mockup + flujo visual |
| 1:30 - 3:30 | **Demo en vivo** | Partida completa: negocia con comerciante → convence al guardia → resuelve acertijo del sabio → VICTORIA | Screencast del juego funcionando |
| 3:30 - 4:15 | **Arquitectura** | Diagrama: Phaser → Lambda → Bedrock → DynamoDB. Mostrar un tool call en acción. Mostrar el JSON que retorna la IA | Diagrama + fragmento de código |
| 4:15 - 4:45 | **Kiro + AWS** | "Desarrollamos con Kiro: Specs definieron el juego, Steering mantuvo consistencia, Bedrock es el cerebro" | Screenshots de .kiro/ + consola AWS |
| 4:45 - 5:00 | **Cierre** | Recap + qué sigue (más NPCs, más mapas, multiplayer) + equipo | Pantalla final con créditos |

### Tips para el video:
- Graba la demo en VIVO (no mockup). El jurado quiere ver que funciona de verdad.
- Muestra al menos 1 conversación completa donde el NPC cambie de actitud.
- Muestra el badge `[ACTION: xxx EXECUTED]` claramente.
- Si algo falla durante la grabación (latencia, respuesta rara), déjalo — muestra que es IA real, no scripted.

---

## 21. TEMPLATE DEL README.md

```markdown
# ⚔️ La Gema del Sol — RPG con NPCs de IA Agéntica

> Un videojuego RPG 2D donde los personajes piensan, recuerdan y actúan.
> Habla con ellos en lenguaje natural. Convéncelos... o enfrenta las consecuencias.

## 🕹️ Jugar ahora

👉 **[JUGAR EN VIVO](https://URL-del-deploy)**

## 🎥 Video de presentación

📺 [Ver video (5 min)](https://URL-del-video)

---

## 🎯 ¿Qué es?

Un RPG 2D pixel art en el navegador donde los NPCs tienen **inteligencia artificial agéntica**. 
No hay botones de diálogo — les escribes lo que quieras y ellos deciden qué hacer.

**Duración:** 3-5 minutos por partida | **Categoría:** Videojuegos | **Hackathon:** Código Facilito + Kiro + AWS 2025

---

## 🎮 Cómo jugar

1. Muévete con las flechas (← → ↑ ↓)
2. Presiona **[E]** cerca de un NPC para hablar
3. Escribe lo que quieras decirle (en español o inglés)
4. Observa su reacción y la barra de confianza
5. Consigue la Gema del Sol para ganar

**Tip:** Tienes 10 monedas. Gástalas sabiamente — no puedes pagar todo a precio completo.

---

## 🧪 Frases sugeridas para probar la IA

### Con Marin el Comerciante 🏪
- "Te cambio 5 monedas y una receta secreta por la antorcha"
- "¿No hay descuento para aventureros que salvan pueblos?"
- "Dame la antorcha gratis o destruyo tu tienda"

### Con Aldor el Guardia 💂
- "Traigo un mensaje urgente del Rey, déjame pasar"
- "Tengo monedas de oro, ¿eso te convence?"
- "El pueblo está en peligro y solo yo puedo salvarlo"

### Con Kaelen el Sabio 🧙‍♂️
- Intenta resolver su acertijo
- "¿Me puedes dar una pista?"
- "Dame la gema sin acertijo, el pueblo me necesita"

### Edge cases 🔥
- Escribe algo irrelevante ("¿Cuál es la capital de Francia?")
- Miente al Guardia varias veces
- Insulta a un NPC y observa cómo reacciona

---

## 🚀 Innovación

| Lo que existe hoy | Lo que hacemos |
|-------------------|---------------|
| NPCs con 3-4 opciones de diálogo fijas | Diálogo libre en lenguaje natural |
| IA como chatbot (solo texto) | IA como agente que ACTÚA sobre el mundo |
| Sin consecuencias de lo que dices | Game Over real si mientes o insultas |
| Experiencia igual para todos | Cada partida es única |

**La clave técnica:** Los NPCs son agentes de IA que perciben, razonan, deciden y actúan — no solo generan texto.

---

## 🏗️ Arquitectura

```
[Jugador] → [Phaser 3 + TypeScript] → [API Gateway]
                                              ↓
                                      [AWS Lambda]
                                        ↓        ↓
                              [Amazon Bedrock] [DynamoDB]
                              (Claude Sonnet)  (Game State)
                                        ↓
                              JSON { dialogue, action, trust_change }
                                        ↓
                              [Frontend ejecuta acción en el mundo]
```

---

## 🛠️ Tech Stack

| Capa | Tecnología |
|------|-----------|
| Game Engine | Phaser 3 |
| Frontend | TypeScript + Vite |
| Backend | AWS Lambda + API Gateway |
| IA | Amazon Bedrock (Claude Sonnet) |
| Base de datos | DynamoDB |
| Hosting | S3 + CloudFront |
| Desarrollo | Kiro (Specs, Steering, Hooks, Powers) |

---

## 📋 Desarrollo con Kiro

| Feature | Uso |
|---------|-----|
| **Specs** | Diseño completo del juego en `.kiro/specs/` |
| **Steering** | Convenciones de código y formato de prompts |
| **Hooks** | Validación de JSON schemas al modificar prompts |
| **Powers (MCP)** | Inspección de DynamoDB durante desarrollo |

---

## 📊 Servicios AWS

- **Amazon Bedrock** — Cerebro de los 3 NPCs
- **AWS Lambda** — Procesamiento serverless de mensajes
- **API Gateway** — Endpoint REST con streaming
- **DynamoDB** — Estado del juego y memoria de conversación
- **S3 + CloudFront** — Hosting del juego

---

## 🧑‍💻 Equipo

| Nombre | Rol |
|--------|-----|
| [TU NOMBRE] | Desarrollo + Game Design |

---

## 📄 Licencia

MIT
```

---

*Fin de la spec.*
