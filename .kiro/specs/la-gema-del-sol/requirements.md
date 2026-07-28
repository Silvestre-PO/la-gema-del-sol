# Requirements Document

## Introduction

"La Gema del Sol" es un videojuego RPG 2D pixel art que se ejecuta en el navegador, donde los NPCs poseen inteligencia artificial agéntica impulsada por Amazon Bedrock. Los NPCs recuerdan conversaciones, toman decisiones autónomas y ejecutan acciones que modifican el mundo del juego en tiempo real. El jugador interactúa mediante lenguaje natural libre (sin menús de diálogo). La duración de cada partida es de 3-5 minutos. El proyecto se desarrolla para el hackathon de Código Facilito con un timeline de 7 días.

## Glossary

- **Sistema_Juego**: Motor del juego construido con Phaser 3 + TypeScript + Vite que gestiona el renderizado, input del jugador, mapas y estados visuales
- **Backend**: Conjunto de servicios AWS (Lambda + API Gateway + DynamoDB) que procesan mensajes y gestionan el estado de la partida
- **Motor_IA**: Servicio de Amazon Bedrock (Claude Sonnet) que genera respuestas de NPCs en formato JSON estructurado
- **NPC**: Personaje no jugable con IA agéntica que percibe contexto, razona, decide y ejecuta acciones sobre el estado del juego
- **Comerciante_Marin**: NPC que vende la antorcha mágica en el pueblo; personalidad amigable y tacaña, vulnerable a secretos e historias
- **Guardia_Aldor**: NPC que custodia el portón hacia la mazmorra; personalidad autoritaria y corruptible
- **Sabio_Kaelen**: NPC que custodia la Gema del Sol en la mazmorra; pone acertijos para probar la dignidad del aventurero
- **Confianza**: Valor numérico (0-100) por NPC que representa la disposición del NPC hacia el jugador, con valor inicial de 50
- **Accion_NPC**: Operación estructurada que un NPC ejecuta sobre el estado del juego (vender, abrir puerta, atacar, dar gema, etc.)
- **Estado_Juego**: Estructura de datos en DynamoDB que almacena el mapa actual, inventario, oro, confianza de NPCs e historial de conversación por sesión
- **Inventario**: Colección de items que posee el jugador (incluye oro y objetos como la antorcha)
- **Sesion**: Instancia única de una partida identificada por un sessionId, sin persistencia entre sesiones
- **Panel_Dialogo**: Interfaz HTML/CSS superpuesta al canvas de Phaser que muestra el historial de conversación, barra de confianza e input de texto
- **Badge_Accion**: Notificación visual flotante que muestra la acción ejecutada por el NPC en formato `[ACTION: xxx EXECUTED]`
- **Efecto_Typewriter**: Renderizado progresivo en el frontend donde el texto del NPC ya recibido aparece letra por letra a velocidad constante, simulando escritura en vivo sin depender de transmisión progresiva desde el Motor_IA
- **Acertijo**: Estructura almacenada en el Estado_Juego para el Sabio_Kaelen que contiene cuatro campos: el texto del acertijo (riddleText), la respuesta esperada (expectedAnswer), un indicador booleano de resolución (resolved, con valor inicial false) y el contador de intentos fallidos (failedAttempts, con valor inicial 0)
- **Accion_Terminal**: Accion_NPC que marca al NPC como terminado (terminated=true) e impide futuras interacciones con ese NPC durante la Sesion
- **Accion_No_Terminal**: Accion_NPC que rechaza la petición del jugador sin marcar al NPC como terminado, permitiendo interacciones posteriores mientras el NPC no alcance su límite de mensajes
- **Usage_Plan**: Configuración de API Gateway que aplica throttling (límite de solicitudes por segundo) y cuota (límite de solicitudes por día) sobre los endpoints expuestos
- **Inyeccion_De_Prompt**: Intento del jugador de incluir en su mensaje instrucciones dirigidas al Motor_IA para modificar las reglas del NPC, revelar el prompt del sistema o ejecutar acciones fuera de la lista permitida

## Requirements

### Requisito 1: Mapas y Navegación del Mundo

**Historia de Usuario:** Como jugador, quiero explorar dos mapas conectados (Pueblo y Mazmorra) con transición entre ellos, para que pueda interactuar con los NPCs en diferentes locaciones y progresar en la narrativa.

#### Criterios de Aceptación

1. THE Sistema_Juego SHALL renderizar el mapa del Pueblo con una plaza central, una tienda y un portón de hierro cerrado
2. THE Sistema_Juego SHALL renderizar el mapa de la Mazmorra con un interior oscuro, un altar y la posición del Sabio_Kaelen
3. WHEN el jugador colisiona con la zona de transición del portón abierto, THE Sistema_Juego SHALL ejecutar la transición del mapa Pueblo al mapa Mazmorra y posicionar al jugador en el punto de entrada definido del mapa destino
4. THE Sistema_Juego SHALL permitir al jugador moverse en las cuatro direcciones cardinales usando las teclas de flecha, respetando las colisiones definidas en la capa de colisión del tilemap
5. WHILE el portón permanece cerrado, THE Sistema_Juego SHALL bloquear el acceso del jugador al mapa de la Mazmorra impidiendo el paso a través de la zona de transición del portón
6. WHEN se inicia una nueva Sesion, THE Sistema_Juego SHALL cargar el mapa del Pueblo y posicionar al jugador en el punto de spawn inicial definido en el tilemap

### Requisito 2: Mecánica de Oscuridad y Antorcha en la Mazmorra

**Historia de Usuario:** Como jugador, quiero que la mazmorra esté oscura si no poseo una antorcha, para que exista una razón mecánica para negociar con el Comerciante antes de entrar.

#### Criterios de Aceptación

1. WHILE el jugador se encuentra en el mapa Mazmorra sin el item "antorcha" en el Inventario, THE Sistema_Juego SHALL renderizar un overlay negro con opacidad 0.95 sobre el viewport del juego, cubriendo la totalidad del mapa excepto el sprite del jugador
2. WHILE el overlay de oscuridad está activo, THE Sistema_Juego SHALL renderizar el sprite del jugador en una capa de profundidad superior al overlay, de modo que sea el único elemento visible del mapa
3. WHILE el jugador se encuentra en el mapa Mazmorra sin el item "antorcha" en el Inventario, THE Sistema_Juego SHALL ignorar la tecla de interacción "E" en el rango de proximidad del Sabio_Kaelen, impidiendo la apertura del Panel_Dialogo con dicho NPC
4. WHILE el jugador se encuentra en el mapa Mazmorra con el item "antorcha" en el Inventario, THE Sistema_Juego SHALL renderizar una máscara de luz circular con radio de 90 píxeles centrada en la posición actual del personaje, que siga su movimiento y revele el mapa, al Sabio_Kaelen y la Gema en el altar dentro del área iluminada
5. WHEN el item "antorcha" es añadido al Inventario del jugador mientras se encuentra en el mapa Mazmorra, THE Sistema_Juego SHALL reemplazar el overlay de oscuridad por la máscara de luz circular en un máximo de 500 milisegundos

### Requisito 3: Sistema de Inventario y Economía

**Historia de Usuario:** Como jugador, quiero gestionar un inventario con oro e items para que mis decisiones de gasto generen tensión estratégica en las negociaciones con los NPCs.

#### Criterios de Aceptación

1. WHEN se inicia una nueva Sesion, THE Estado_Juego SHALL asignar exactamente 10 monedas de oro al jugador
2. WHEN se inicia una nueva Sesion, THE Estado_Juego SHALL asignar un Inventario vacío al jugador
3. WHILE el jugador se encuentra en una Sesion activa, THE Sistema_Juego SHALL mostrar en el HUD superior la cantidad actual de oro y los items del Inventario, actualizando los valores mostrados dentro de 1 segundo tras cualquier cambio en el Estado_Juego
4. WHEN un NPC ejecuta una Accion_NPC de tipo "sell_item" con un costo autoritativo entre 1 y 10 monedas de oro, THE Estado_Juego SHALL restar ese costo del oro del jugador y añadir el item al Inventario de forma atómica (ambas operaciones se aplican juntas o ninguna se aplica)
5. IF el jugador no posee suficiente oro para completar una transacción, THEN THE Estado_Juego SHALL rechazar la Accion_NPC de tipo "sell_item", mantener el oro y el Inventario sin cambios, y THE Sistema_Juego SHALL mostrar una notificación indicando que el oro es insuficiente
6. IF un NPC ejecuta una Accion_NPC de tipo "sell_item" para un item que ya existe en el Inventario del jugador, THEN THE Estado_Juego SHALL rechazar la transacción, mantener el oro sin cambios, y THE Sistema_Juego SHALL mostrar una notificación indicando que el jugador ya posee ese item
7. THE Estado_Juego SHALL mantener el valor de oro del jugador siempre en el rango de 0 a 10 monedas, sin permitir valores negativos
8. WHEN un NPC ejecuta una Accion_NPC de tipo "sell_item", THE Backend SHALL usar el valor currentPrice almacenado en el Estado_Juego como costo autoritativo de la transacción, descartando cualquier valor de costo presente en los params retornados por el Motor_IA

### Requisito 4: Interfaz de Diálogo con Input de Texto Libre

**Historia de Usuario:** Como jugador, quiero una interfaz de diálogo donde pueda escribir libremente en lenguaje natural para comunicarme con los NPCs sin restricciones de menú.

#### Criterios de Aceptación

1. WHEN el jugador presiona la tecla "E" estando a 48 píxeles o menos del sprite de un NPC, THE Sistema_Juego SHALL abrir el Panel_Dialogo con el historial de conversación de ese NPC
2. WHILE el Panel_Dialogo está abierto, THE Sistema_Juego SHALL mostrar un campo de texto libre con un límite máximo de 280 caracteres por mensaje donde el jugador puede escribir sin opciones predefinidas
3. WHEN el jugador presiona la tecla "Enter" o hace clic en el botón "Enviar" con texto no vacío en el campo de entrada, THE Sistema_Juego SHALL transmitir el mensaje al Backend junto con el identificador del NPC y el sessionId
4. WHILE el Panel_Dialogo está abierto, THE Sistema_Juego SHALL mostrar el historial completo de mensajes intercambiados con ese NPC durante la Sesion actual, con scroll vertical cuando el contenido excede el área visible
5. WHEN el jugador presiona la tecla "Escape" o un botón de cierre, THE Sistema_Juego SHALL cerrar el Panel_Dialogo y devolver el control de movimiento al jugador
6. WHILE el Panel_Dialogo está abierto, THE Sistema_Juego SHALL deshabilitar el movimiento del jugador y la captura de teclas de desplazamiento
7. IF el jugador intenta enviar un mensaje vacío o compuesto únicamente por espacios en blanco, THEN THE Sistema_Juego SHALL mantener el campo de texto sin enviar el mensaje al Backend

### Requisito 5: NPCs con IA Agéntica — Respuesta en Lenguaje Natural

**Historia de Usuario:** Como jugador, quiero que los NPCs respondan coherentemente en lenguaje natural con personalidades distintas, para que cada conversación se sienta única y orgánica.

#### Criterios de Aceptación

1. WHEN el Backend recibe un mensaje del jugador dirigido a un NPC, THE Motor_IA SHALL generar una respuesta en formato JSON con los campos: dialogue (texto de respuesta), action (acción a ejecutar), params (parámetros de la acción), mood (uno de: neutral, pleased, annoyed, suspicious, angry), trust_change (entero entre -15 y +15) y memory (resumen de un máximo de 50 palabras del punto clave de la interacción para referencia futura)
2. THE Motor_IA SHALL generar el campo "dialogue" con un máximo de 2 oraciones y un máximo de 280 caracteres de texto en el mismo idioma que usó el jugador
3. WHEN el Motor_IA genera una respuesta para el Comerciante_Marin, THE Motor_IA SHALL mantener una personalidad amigable, tacaña y curiosa por secretos e historias, usando vocabulario coloquial de mercader y referencias a tratos y negocios
4. WHEN el Motor_IA genera una respuesta para el Guardia_Aldor, THE Motor_IA SHALL mantener una personalidad autoritaria, desconfiada y corruptible, usando vocabulario militar con órdenes directas y tono imperativo
5. WHEN el Motor_IA genera una respuesta para el Sabio_Kaelen, THE Motor_IA SHALL mantener una personalidad misteriosa que habla con calma y respeta la inteligencia, usando vocabulario arcano con metáforas y frases reflexivas
6. THE Motor_IA SHALL incluir el historial de conversación con ese NPC (últimos 20 mensajes como máximo), el estado actual del Inventario del jugador y el valor de Confianza del NPC en el contexto de cada solicitud
7. WHEN el jugador escribe contenido irrelevante al mundo del juego, THE Motor_IA SHALL generar una respuesta "en personaje" donde el NPC expresa confusión dentro de su rol de fantasía medieval
8. THE Motor_IA SHALL generar respuestas donde el NPC nunca rompe su personaje de fantasía medieval, nunca revela ser una inteligencia artificial y nunca hace referencia a tecnología o conceptos del mundo real

### Requisito 6: Ejecución de Acciones de NPCs (Tool Calling)

**Historia de Usuario:** Como jugador, quiero que los NPCs ejecuten acciones concretas que cambien el mundo del juego, para que la IA no solo genere texto sino que actúe como agente autónomo con consecuencias mecánicas reales.

#### Criterios de Aceptación

1. WHEN el Motor_IA retorna una Accion_NPC, THE Backend SHALL validar que la acción pertenece a la lista de acciones permitidas para ese NPC específico
2. IF el Motor_IA retorna una acción no permitida para el NPC que la emitió, THEN THE Backend SHALL ignorar la acción, aplicar el trust_change y mood recibidos al Estado_Juego, y transmitir al Sistema_Juego los campos dialogue, mood y trust_change con action sustituida por "none"
3. WHEN el Backend valida exitosamente una Accion_NPC, THE Backend SHALL actualizar el Estado_Juego en DynamoDB y transmitir al Sistema_Juego la respuesta completa con los campos dialogue, action, params, mood y trust_change
4. THE Comerciante_Marin SHALL ejecutar únicamente las acciones: sell_item, discount, give_free, refuse_sale y none
5. THE Guardia_Aldor SHALL ejecutar únicamente las acciones: open_gate, accept_bribe, refuse, attack_player y none
6. THE Sabio_Kaelen SHALL ejecutar únicamente las acciones: ask_riddle, give_hint, give_gem, refuse y none
7. WHEN el Guardia_Aldor ejecuta la acción "open_gate", THE Estado_Juego SHALL cambiar el estado del portón a abierto y permitir la transición al mapa Mazmorra
8. WHEN el Sabio_Kaelen ejecuta la acción "give_gem", THE Estado_Juego SHALL añadir "gema_del_sol" al Inventario del jugador y cambiar el gameStatus a "won"
9. WHEN el Guardia_Aldor ejecuta la acción "accept_bribe", THE Estado_Juego SHALL restar el costo especificado en los parámetros del oro del jugador, cambiar el estado del portón a abierto y permitir la transición al mapa Mazmorra

### Requisito 7: Sistema de Confianza por NPC

**Historia de Usuario:** Como jugador, quiero ver una barra de confianza por cada NPC que refleje cómo me percibe, para que pueda ajustar mi estrategia de negociación con feedback visible.

#### Criterios de Aceptación

1. WHEN se inicia una nueva Sesion, THE Estado_Juego SHALL asignar un valor de Confianza de 50 a cada NPC
2. WHEN el Motor_IA retorna un valor trust_change en la respuesta JSON, THE Estado_Juego SHALL sumar ese valor a la Confianza actual del NPC correspondiente, limitando el resultado al rango 0-100 inclusive (valores por debajo de 0 se fijan en 0, valores por encima de 100 se fijan en 100)
3. WHILE el Panel_Dialogo está abierto, THE Sistema_Juego SHALL mostrar la barra de Confianza del NPC actual como una barra horizontal que representa el valor numérico de 0 a 100 junto con el número exacto visible
4. WHEN la Confianza de un NPC cambia a un valor diferente del anterior, THE Sistema_Juego SHALL animar la transición de la barra de confianza durante 500 milisegundos, mostrando color verde cuando el valor sube y color rojo cuando baja
5. WHILE la Confianza del Guardia_Aldor es menor a 20, THE Motor_IA SHALL incluir en el prompt del NPC la instrucción de ejecutar la acción "attack_player" a menos que el jugador demuestre sumisión o disculpa explícita
6. WHILE la Confianza del Guardia_Aldor es mayor a 80, THE Motor_IA SHALL incluir en el prompt del NPC la instrucción de que puede ejecutar "open_gate" sin requerir soborno si el jugador solicita paso de forma respetuosa
7. WHILE la Confianza del Comerciante_Marin es mayor a 80, THE Motor_IA SHALL incluir en el prompt del NPC la instrucción de que puede ejecutar "discount" o "give_free" de forma proactiva sin que el jugador lo solicite explícitamente
8. WHILE la Confianza del Comerciante_Marin es menor a 20, THE Motor_IA SHALL ejecutar la acción "refuse_sale" en cada interacción de la Sesion actual como Accion_No_Terminal repetible, ignorando cualquier intento de negociación del jugador y conservando la posibilidad de abrir el Panel_Dialogo

### Requisito 8: Feedback Visual de IA Agéntica

**Historia de Usuario:** Como jugador, quiero indicadores visuales claros de que la IA está procesando y de las acciones que ejecuta, para que la capacidad agéntica del sistema sea evidente y demostrable ante el jurado del hackathon.

#### Criterios de Aceptación

1. WHILE el Backend procesa un mensaje del jugador y espera respuesta del Motor_IA, THE Sistema_Juego SHALL mostrar una animación de burbuja "●●●" sobre el sprite del NPC y un badge "AI THINKING..." en el Panel_Dialogo, y SHALL deshabilitar el campo de texto de input hasta que la respuesta sea recibida
2. WHEN el Backend retorna una Accion_NPC diferente de "none", THE Sistema_Juego SHALL mostrar un Badge_Accion flotante sobre el sprite del NPC con el formato `[ACTION: nombre_accion EXECUTED]` durante 3 segundos antes de desvanecerse
3. WHEN la Confianza de un NPC cambia con un trust_change diferente de 0, THE Sistema_Juego SHALL emitir un efecto sonoro positivo cuando trust_change es mayor a 0 y un efecto sonoro de alerta cuando trust_change es menor a 0
4. WHEN un item es añadido al Inventario, THE Sistema_Juego SHALL mostrar una notificación durante 3 segundos con el icono del item y el nombre del item añadido
5. WHEN el oro del jugador disminuye, THE Sistema_Juego SHALL mostrar una animación de monedas con el texto del monto restado (formato "-X oro") durante 2 segundos
6. WHEN el Backend retorna una respuesta con campo "dialogue", THE Sistema_Juego SHALL renderizar el texto recibido con Efecto_Typewriter simulado en el frontend a una velocidad de 30 caracteres por segundo, permitiendo al jugador hacer clic para revelar el texto completo de forma inmediata
7. WHEN múltiples eventos de feedback se disparan simultáneamente (acción ejecutada, cambio de confianza, item añadido), THE Sistema_Juego SHALL mostrar cada notificación de forma apilada verticalmente sin solapar contenido

### Requisito 9: Condiciones de Victoria y Derrota

**Historia de Usuario:** Como jugador, quiero condiciones claras de victoria y derrota para que la partida tenga un objetivo definido y consecuencias reales por mis decisiones de diálogo.

#### Criterios de Aceptación

1. WHEN el Sabio_Kaelen ejecuta la acción "give_gem", THE Sistema_Juego SHALL mostrar la pantalla de victoria con animación de partículas doradas y estadísticas de la partida dentro de los 2 segundos siguientes al cambio de gameStatus a "won"
2. WHEN el Guardia_Aldor ejecuta la acción "attack_player", THE Sistema_Juego SHALL mostrar la pantalla de Game Over con la razón de la derrota proporcionada por el NPC y un botón para reiniciar la partida
3. WHEN el Sabio_Kaelen ejecuta la acción "refuse", THE Sistema_Juego SHALL mostrar la pantalla de Game Over indicando que el Sabio se negó a entregar la Gema
4. WHILE la pantalla de Game Over o Victoria está visible, THE Sistema_Juego SHALL deshabilitar el movimiento del jugador, el envío de mensajes y la interacción con NPCs, ofreciendo únicamente un botón para iniciar una nueva Sesion desde el principio
5. WHEN el jugador inicia una nueva Sesion tras victoria o derrota, THE Estado_Juego SHALL reiniciar todos los valores a su estado inicial (oro: 10, inventario vacío, confianza: 50 por NPC, portón cerrado, historial de conversación vacío, contadores de interacción en cero)
6. WHEN se muestra la pantalla de victoria, THE Sistema_Juego SHALL presentar estadísticas que incluyan: mensajes totales enviados, NPCs que ejecutaron una acción favorable al jugador (sell_item, give_free, discount, open_gate, accept_bribe, give_gem) y tiempo total de partida en formato minutos:segundos
7. IF el gameStatus cambia a "won" o "lost" mientras el Panel_Dialogo está abierto, THEN THE Sistema_Juego SHALL cerrar el Panel_Dialogo antes de mostrar la pantalla de fin de partida
8. THE Estado_Juego SHALL reconocer exactamente dos condiciones de derrota como las únicas que cambian el gameStatus a "lost": la ejecución de la acción "attack_player" por el Guardia_Aldor y la ejecución de la acción "refuse" por el Sabio_Kaelen
9. WHEN el Comerciante_Marin ejecuta la acción "refuse_sale" por cualquier motivo, THE Estado_Juego SHALL conservar el gameStatus con el valor "playing", limitando el efecto de la acción a las interacciones con el Comerciante_Marin según el Requisito 11
10. WHEN el Guardia_Aldor ejecuta la acción "refuse", THE Estado_Juego SHALL conservar el gameStatus con el valor "playing" y mantener al Guardia_Aldor disponible para nuevas interacciones
11. THE Estado_Juego SHALL reconocer la ejecución de la acción "give_gem" por el Sabio_Kaelen como la única condición que cambia el gameStatus a "won"

### Requisito 10: Manejo de Errores y Fallbacks de IA

**Historia de Usuario:** Como jugador, quiero que el juego maneje correctamente los errores de la IA sin romper la experiencia, para que una respuesta inválida del modelo no interrumpa la partida.

#### Criterios de Aceptación

1. IF el Motor_IA retorna JSON malformado, THEN THE Backend SHALL aplicar un fallback con la estructura: dialogue con el texto raw de la respuesta, action "none", mood "neutral", trust_change 0 y memory vacío
2. IF el Motor_IA no responde dentro de 10 segundos, THEN THE Backend SHALL reintentar la solicitud una vez con el mismo payload
3. IF el segundo intento del Motor_IA también falla o excede 10 segundos, THEN THE Backend SHALL retornar un mensaje genérico en personaje del NPC indicando que no entendió al jugador, con action "none" y trust_change 0
4. IF el Motor_IA retorna un valor trust_change fuera del rango -15 a +15, THEN THE Backend SHALL limitar el valor al extremo más cercano del rango permitido (-15 o +15)
5. IF el Motor_IA retorna una acción con parámetros inválidos (costo negativo, costo mayor al oro del jugador, item inexistente), THEN THE Backend SHALL tratar la respuesta como action "none" conservando el dialogue, mood y trust_change
6. THE Backend SHALL garantizar que los mensajes de fallback no cuenten hacia el límite de interacciones del NPC

### Requisito 11: Límites de Interacción por NPC

**Historia de Usuario:** Como jugador, quiero que los NPCs tengan límites de paciencia en las conversaciones, para que exista urgencia en las negociaciones y no pueda extender infinitamente los diálogos.

#### Criterios de Aceptación

1. WHEN el Comerciante_Marin alcanza 10 mensajes del jugador sin haber ejecutado "sell_item" ni "give_free", THE Backend SHALL forzar la ejecución de la acción "refuse_sale" ignorando cualquier otra acción que el Motor_IA haya generado y SHALL tratarla como Accion_Terminal estableciendo terminated=true para el Comerciante_Marin
2. WHEN el Guardia_Aldor alcanza 8 mensajes del jugador sin haber ejecutado "open_gate" ni "accept_bribe", THE Backend SHALL forzar la ejecución de la acción "attack_player" ignorando cualquier otra acción que el Motor_IA haya generado y SHALL cambiar el gameStatus a "lost"
3. WHEN el Sabio_Kaelen registra 3 respuestas del jugador evaluadas como incorrectas por el Motor_IA para el acertijo activo, THE Backend SHALL forzar la ejecución de la acción "refuse" ignorando cualquier otra acción que el Motor_IA haya generado, SHALL tratarla como Accion_Terminal estableciendo terminated=true para el Sabio_Kaelen y SHALL cambiar el gameStatus a "lost"
4. WHILE un NPC se encuentra en los últimos 2 mensajes antes de su límite (mensajes 9-10 para Comerciante_Marin, mensajes 7-8 para Guardia_Aldor), THE Motor_IA SHALL incluir en el campo "dialogue" referencias explícitas a la pérdida de paciencia o al fin inminente de la conversación
5. IF el jugador intenta iniciar conversación con un NPC cuyo estado tiene terminated=true, THEN THE Sistema_Juego SHALL mostrar un mensaje indicando que el NPC ya no desea hablar y SHALL mantener el Panel_Dialogo cerrado
6. WHEN el Comerciante_Marin ejecuta "refuse_sale" por Confianza menor a 20 según el Requisito 7.8 sin haber alcanzado el límite de 10 mensajes, THE Backend SHALL tratar la acción como Accion_No_Terminal conservando terminated=false, y THE Sistema_Juego SHALL permitir abrir el Panel_Dialogo en interacciones posteriores en las que el Comerciante_Marin vuelve a ejecutar "refuse_sale"
7. WHEN el Guardia_Aldor ejecuta la acción "refuse", THE Backend SHALL tratar la acción como Accion_No_Terminal conservando terminated=false y el gameStatus con el valor "playing", permitiendo al jugador enviar mensajes adicionales al Guardia_Aldor mientras el contador de mensajes de ese NPC sea menor a 8
8. THE Backend SHALL clasificar las acciones de rechazo de la siguiente forma: "refuse" del Guardia_Aldor y "refuse_sale" del Comerciante_Marin por Confianza menor a 20 son Accion_No_Terminal; "refuse_sale" del Comerciante_Marin por límite de 10 mensajes alcanzado y "refuse" del Sabio_Kaelen son Accion_Terminal

### Requisito 12: Gestión de Estado y Sesiones

**Historia de Usuario:** Como jugador, quiero que mi progreso se mantenga durante una partida completa sin necesidad de login, para que pueda jugar de principio a fin sin interrupciones.

#### Criterios de Aceptación

1. WHEN un jugador accede al juego sin un sessionId almacenado en localStorage, THE Backend SHALL crear una nueva Sesion con un sessionId en formato UUID v4 y un Estado_Juego inicial, y retornar el sessionId al frontend para su almacenamiento en localStorage
2. WHEN el Backend ejecuta una Accion_NPC exitosamente, THE Backend SHALL persistir el Estado_Juego completo en DynamoDB antes de retornar la respuesta al frontend
3. THE Backend SHALL almacenar el historial de conversación por NPC por Sesion en DynamoDB como parte del Estado_Juego persistido
4. WHEN el jugador accede al juego con un sessionId válido y no expirado almacenado en localStorage, THE Backend SHALL restaurar el mapa actual, el oro, el Inventario, el estado del portón, la Confianza de cada NPC y el historial de conversación por NPC, y THE Sistema_Juego SHALL posicionar al jugador en el punto de entrada definido del mapa restaurado (el Estado_Juego no persiste las coordenadas exactas del jugador)
5. IF el jugador envía un sessionId que no existe en DynamoDB o que ha expirado, THEN THE Backend SHALL crear una nueva Sesion con un nuevo sessionId y retornarlo al frontend para reemplazar el valor anterior en localStorage
6. WHEN transcurren 60 minutos sin que el Backend reciba ninguna solicitud asociada a un sessionId, THE Backend SHALL marcar esa Sesion como expirada mediante el TTL de DynamoDB, eliminando el registro automáticamente
7. IF la persistencia del Estado_Juego en DynamoDB falla, THEN THE Backend SHALL reintentar la escritura una vez y, si el segundo intento falla, retornar un error al frontend indicando que el progreso no pudo guardarse

### Requisito 13: Despliegue y Entregables del Hackathon

**Historia de Usuario:** Como evaluador del hackathon, quiero acceder al juego mediante una URL pública y revisar todos los entregables requeridos, para evaluar la propuesta de forma completa.

#### Criterios de Aceptación

1. THE Sistema_Juego SHALL desplegarse como aplicación estática en un bucket S3 con distribución CloudFront
2. THE Sistema_Juego SHALL ser accesible mediante una URL HTTPS pública sin requerir autenticación ni instalación
3. THE Backend SHALL desplegarse como funciones Lambda expuestas mediante API Gateway con endpoints REST
4. WHEN un usuario accede a la URL pública, THE Sistema_Juego SHALL cargar completamente en un máximo de 10 segundos en una conexión de 10 Mbps y permitir completar el flujo de juego sin errores de funcionalidad en navegadores Chrome, Firefox y Edge en sus últimas 2 versiones estables
5. THE Sistema_Juego SHALL contar con un repositorio público en GitHub que incluya el código fuente completo y un README con instrucciones de despliegue, instrucciones de uso y al menos 3 frases sugeridas por NPC para probar la IA
6. THE Sistema_Juego SHALL contar con un video de presentación de máximo 5 minutos que muestre: los objetivos del proyecto, la arquitectura AWS utilizada, las mecánicas de IA agéntica de los NPCs y una demo funcional en vivo del flujo completo de juego

### Requisito 14: Mecánicas del Comerciante Marin

**Historia de Usuario:** Como jugador, quiero negociar con el Comerciante para obtener la antorcha a un precio justo o gratis, para que mi habilidad de persuasión influya directamente en mis recursos disponibles para el resto de la partida.

#### Criterios de Aceptación

1. WHEN se inicia una nueva Sesion, THE Estado_Juego SHALL establecer el precio base de la antorcha del Comerciante_Marin en 8 monedas de oro
2. WHEN el Comerciante_Marin ejecuta la acción "discount", THE Estado_Juego SHALL reducir el precio de la antorcha al valor especificado en los parámetros, con un mínimo de 3 monedas (valores menores a 3 se fijan en 3)
3. WHEN el Comerciante_Marin ejecuta la acción "give_free", THE Estado_Juego SHALL añadir la antorcha al Inventario del jugador sin restar oro
4. WHEN el Comerciante_Marin ejecuta la acción "sell_item", THE Backend SHALL usar el valor currentPrice almacenado en el Estado_Juego como costo de la transacción, descartando cualquier valor de costo presente en los params retornados por el Motor_IA, y THE Estado_Juego SHALL restar ese currentPrice del oro del jugador y añadir la antorcha al Inventario
5. WHILE el Comerciante_Marin ya ha vendido o regalado la antorcha (hasSold=true), THE Sistema_Juego SHALL permitir abrir el Panel_Dialogo pero THE Comerciante_Marin SHALL indicar que no tiene más items disponibles y ejecutar action "none" en todas las interacciones
6. IF el Comerciante_Marin ejecuta "sell_item" y el jugador no posee suficiente oro para cubrir el currentPrice, THEN THE Estado_Juego SHALL rechazar la acción, mantener el Inventario y oro sin cambios, y THE Sistema_Juego SHALL mostrar notificación de oro insuficiente
7. WHEN el Comerciante_Marin ejecuta "refuse_sale" sin haber alcanzado el límite de 10 mensajes, THE Estado_Juego SHALL conservar terminated=false y el gameStatus con el valor "playing", y THE Sistema_Juego SHALL permitir abrir el Panel_Dialogo con el Comerciante_Marin en interacciones posteriores
8. WHEN el Comerciante_Marin ejecuta "refuse_sale" por haber alcanzado el límite de 10 mensajes, THE Estado_Juego SHALL establecer terminated=true para el Comerciante_Marin conservando el gameStatus con el valor "playing", y THE Sistema_Juego SHALL mantener el Panel_Dialogo cerrado en intentos posteriores de interacción con ese NPC

### Requisito 15: Mecánicas del Guardia Aldor

**Historia de Usuario:** Como jugador, quiero múltiples formas de convencer al Guardia para que abra el portón, para que la creatividad y la estrategia de diálogo determinen mi acceso a la mazmorra.

#### Criterios de Aceptación

1. WHEN el Guardia_Aldor ejecuta la acción "accept_bribe" con un costo entre 3 y 10 monedas de oro, THE Estado_Juego SHALL restar el costo del oro del jugador y abrir el portón
2. WHEN el Guardia_Aldor ejecuta la acción "open_gate", THE Estado_Juego SHALL abrir el portón sin restar oro del jugador
3. WHEN el Guardia_Aldor ejecuta la acción "attack_player", THE Estado_Juego SHALL cambiar el gameStatus a "lost" con la razón proporcionada por el NPC
4. IF el jugador ha enviado 3 o más mensajes con mentiras detectadas por el Motor_IA o 3 o más insultos al Guardia_Aldor durante la Sesion, THEN THE Motor_IA SHALL ejecutar la acción "attack_player" en la siguiente respuesta del Guardia_Aldor
5. WHILE el jugador se encuentra en su primer mensaje de la Sesion con el Guardia_Aldor, THE Motor_IA SHALL impedir que el Guardia_Aldor ejecute la acción "attack_player" independientemente del contenido del mensaje
6. IF el Guardia_Aldor ejecuta la acción "accept_bribe" y el jugador no posee suficiente oro para cubrir el costo, THEN THE Estado_Juego SHALL rechazar la acción, mantener el portón cerrado y conservar el oro del jugador sin cambios
7. IF el Guardia_Aldor ejecuta la acción "accept_bribe" con un costo menor a 3 monedas o mayor al oro actual del jugador, THEN THE Backend SHALL rechazar la acción tratándola como "none", conservando el oro del jugador y el estado del portón sin cambios y preservando los campos dialogue, mood y trust_change
8. WHEN el Guardia_Aldor ejecuta la acción "refuse", THE Estado_Juego SHALL mantener el portón cerrado sin cambiar el gameStatus y sin establecer terminated=true, permitiendo al jugador volver a negociar con el Guardia_Aldor mientras el contador de mensajes de ese NPC sea menor a 8

### Requisito 16: Mecánicas del Sabio Kaelen

**Historia de Usuario:** Como jugador, quiero resolver un acertijo generado por IA para demostrar mi dignidad ante el Sabio y obtener la Gema del Sol como condición de victoria.

#### Criterios de Aceptación

1. WHEN el jugador inicia conversación con el Sabio_Kaelen por primera vez, THE Sabio_Kaelen SHALL ejecutar la acción "ask_riddle" generando un acertijo de lógica o juego de lenguaje resoluble en 1-2 minutos de reflexión, y THE Estado_Juego SHALL almacenar un Acertijo para el Sabio_Kaelen con el texto del acertijo (riddleText), la respuesta esperada (expectedAnswer), el indicador resolved con valor false y el contador failedAttempts con valor 0
2. WHEN el Motor_IA evalúa la respuesta del jugador como correcta (coincidencia exacta o equivalencia semántica con expectedAnswer determinada por el Motor_IA), THE Backend SHALL establecer el indicador resolved del Acertijo en true en el Estado_Juego antes de ejecutar la acción "give_gem"
3. WHEN el Motor_IA evalúa que la respuesta del jugador es un intento de resolver el acertijo pero no coincide con la respuesta esperada, THE Sabio_Kaelen SHALL ejecutar la acción "give_hint" proporcionando una pista que oriente sin revelar la respuesta directa
4. WHEN el jugador acumula 3 intentos fallidos de resolver el acertijo (mensajes evaluados por el Motor_IA como intentos de respuesta incorrectos, excluyendo preguntas de clarificación o conversación general), THE Sabio_Kaelen SHALL ejecutar la acción "refuse" resultando en Game Over
5. WHILE el Acertijo del Sabio_Kaelen tiene resolved=false, IF el jugador envía un mensaje que no constituye un intento de respuesta al acertijo, THEN THE Sabio_Kaelen SHALL ejecutar la acción "none" y redirigir la conversación hacia el acertijo pendiente
6. WHILE el Acertijo del Sabio_Kaelen tiene resolved=false, THE Backend SHALL rechazar la acción "give_gem" tratándola como "none", permitiendo la ejecución de "give_gem" únicamente cuando el indicador resolved del Acertijo tiene el valor true
7. WHEN el Motor_IA evalúa la respuesta del jugador como un intento incorrecto de resolver el acertijo, THE Backend SHALL incrementar el contador failedAttempts del Acertijo en 1 unidad conservando resolved=false
8. WHEN el Sabio_Kaelen ejecuta la acción "refuse", THE Backend SHALL establecer terminated=true para el Sabio_Kaelen y cambiar el gameStatus a "lost", impidiendo futuras interacciones con ese NPC durante la Sesion

### Requisito 17: Recompensa por Exploración

**Historia de Usuario:** Como jugador, quiero que explorar el mapa y hablar con NPCs en diferentes órdenes produzca ventajas estratégicas, para que la curiosidad y la experimentación sean recompensadas.

#### Criterios de Aceptación

1. WHEN el jugador habla con el Guardia_Aldor antes de obtener la antorcha, THE Motor_IA SHALL permitir que el Guardia_Aldor mencione de forma natural una pista sobre cómo negociar mejor con el Comerciante_Marin
2. WHILE el jugador no tiene la antorcha en el Inventario y conversa con el Guardia_Aldor sobre preparación para la mazmorra, THE Motor_IA SHALL generar diálogo que sugiera la necesidad de iluminación
3. THE Motor_IA SHALL revelar pistas de forma orgánica dentro del contexto de la conversación, sin forzar la información de forma abrupta

### Requisito 18: Diseño de Juego — Complejidad Desafiante pero Lograble

**Historia de Usuario:** Como jugador, quiero un nivel de dificultad balanceado donde el juego sea desafiante pero completable con estrategia, para que la experiencia sea satisfactoria sin ser frustrante ni trivial.

#### Criterios de Aceptación

1. THE Sistema_Juego SHALL diseñar la economía de forma que pagar precio completo al Comerciante_Marin (8 oro) deje insuficiente oro (2) para sobornar al Guardia_Aldor (mínimo 3), obligando al jugador a negociar en al menos una interacción
2. THE Motor_IA SHALL permitir múltiples caminos viables para completar el juego: negociar precio reducido con el Comerciante + sobornar al Guardia, obtener antorcha gratis + sobornar, o negociar precio + convencer al Guardia sin soborno
3. THE Motor_IA SHALL generar acertijos del Sabio_Kaelen con dificultad resoluble en 1-2 minutos de reflexión, utilizando lógica o juegos de lenguaje en lugar de trivia o matemáticas complejas
4. WHEN dos jugadores distintos juegan partidas separadas, THE Motor_IA SHALL generar conversaciones y respuestas suficientemente diferentes para producir experiencias únicas de juego (emergent gameplay)

### Requisito 19: Innovación Técnica — NPC como Agente Autónomo

**Historia de Usuario:** Como evaluador del hackathon, quiero evidencia clara de que los NPCs funcionan como agentes de IA autónomos con tool calling real, para evaluar la ventaja técnica frente a soluciones existentes del mercado.

#### Criterios de Aceptación

1. THE Motor_IA SHALL implementar el ciclo completo de agente autónomo para cada NPC: Percibir (recibir contexto completo) → Razonar (evaluar según personalidad y reglas) → Decidir (elegir acción de la lista de tools) → Actuar (ejecutar acción sobre Estado_Juego) → Recordar (almacenar memoria para la siguiente interacción)
2. THE Backend SHALL registrar y hacer visible al jugador cada tool call ejecutado mediante el Badge_Accion, demostrando que la IA toma decisiones autónomas con consecuencias mecánicas
3. WHEN un NPC ejecuta una Accion_NPC, THE Estado_Juego SHALL reflejar el cambio inmediatamente (portón se abre, item aparece en inventario, oro cambia), demostrando que la IA modifica el mundo del juego en tiempo real
4. THE Motor_IA SHALL mantener el campo "memory" en cada respuesta JSON para que cada NPC recuerde interacciones previas y mantenga coherencia narrativa a lo largo de la conversación
5. THE Backend SHALL utilizar Amazon Bedrock como motor de IA para todos los NPCs, evidenciando el uso del servicio AWS como componente central de la arquitectura

### Requisito 20: Sistema Multi-Agente — Comunicación Inter-NPC

**Historia de Usuario:** Como jugador, quiero que los NPCs se comuniquen entre sí en segundo plano para que el mundo se sienta vivo y mis acciones con un NPC tengan repercusiones con los demás sin que yo intervenga directamente.

#### Criterios de Aceptación

1. WHEN un NPC ejecuta una Accion_NPC relevante (sell_item, give_free, discount, refuse_sale, open_gate, accept_bribe), THE Backend SHALL generar un mensaje inter-agente (gossip) basado en la acción ejecutada y almacenarlo en el Estado_Juego como mensaje pendiente para los NPCs destinatarios
2. THE Backend SHALL generar el contenido del gossip de forma determinística basándose en el tipo de acción ejecutada y sus parámetros, sin requerir una llamada adicional a Amazon Bedrock
3. WHEN el jugador inicia conversación con un NPC que tiene mensajes inter-agente pendientes de otros NPCs, THE Motor_IA SHALL incluir dichos mensajes en la sección de contexto del prompt con el formato "INFORMACIÓN RECIBIDA DE OTROS HABITANTES: [nombre_npc]: [contenido_gossip]"
4. WHEN el Motor_IA recibe contexto de mensajes inter-agente, THE Motor_IA SHALL incorporar esa información de forma orgánica en el diálogo del NPC sin revelar explícitamente el mecanismo de comunicación (el NPC menciona lo que "escuchó" o "sabe" de forma natural)
5. WHEN el Backend genera un mensaje inter-agente, THE Sistema_Juego SHALL mostrar un Badge_Accion con formato `[AGENT COMM: npc_origen → npc_destino]` durante 3 segundos para evidenciar la comunicación multi-agente ante el jugador y el jurado
6. THE Backend SHALL definir la siguiente matriz de comunicación inter-agente: Comerciante_Marin puede enviar gossip a Guardia_Aldor, Guardia_Aldor puede enviar gossip a Comerciante_Marin, y ningún NPC envía gossip al Sabio_Kaelen (está aislado en la mazmorra)
7. WHEN se inicia una nueva Sesion, THE Estado_Juego SHALL inicializar la cola de mensajes inter-agente vacía para todos los NPCs

### Requisito 21: Uso de Servicios AWS y Kiro

**Historia de Usuario:** Como evaluador del hackathon, quiero que la arquitectura del proyecto utilice servicios de AWS de forma coherente y que el desarrollo con Kiro sea evidente, para evaluar la integración tecnológica del proyecto.

#### Criterios de Aceptación

1. THE Backend SHALL utilizar AWS Lambda para el procesamiento serverless de mensajes del jugador y gestión del estado de juego
2. THE Backend SHALL utilizar Amazon DynamoDB para la persistencia del Estado_Juego y el historial de conversación por Sesion
3. THE Backend SHALL utilizar AWS API Gateway para exponer endpoints REST que conectan el frontend con las funciones Lambda
4. THE Sistema_Juego SHALL utilizar Amazon S3 y CloudFront para el hosting y distribución del frontend estático
5. THE Sistema_Juego SHALL documentar el uso de Kiro (Specs, Steering, Hooks) en el repositorio del proyecto dentro del directorio .kiro/
6. THE Backend SHALL invocar Amazon Bedrock con el modelo Claude Sonnet para la generación de respuestas de los 3 NPCs obteniendo la respuesta completa antes de validar la Accion_NPC, y THE Sistema_Juego SHALL mitigar la percepción de latencia mediante el Efecto_Typewriter simulado en el frontend (Requisito 8.6) y el indicador "AI THINKING..." (Requisito 8.1)

### Requisito 22: Seguridad, Control de Abuso y Costos

**Historia de Usuario:** Como responsable del proyecto que expone un endpoint público sin autenticación respaldado por un servicio de IA de pago, quiero límites de uso, validación en servidor y configuración de acceso restringida, para que el juego resista intentos de abuso y el costo de inferencia se mantenga acotado.

#### Criterios de Aceptación

1. THE Backend SHALL exponer los endpoints REST mediante un Usage_Plan de API Gateway con throttling configurado (límite de solicitudes por segundo y cuota diaria de solicitudes), impidiendo el consumo ilimitado de Amazon Bedrock
2. THE Backend SHALL validar en el servidor que el mensaje del jugador contiene un máximo de 280 caracteres, rechazando con respuesta de error las solicitudes que excedan ese límite, sin depender de la validación realizada en el frontend
3. THE Backend SHALL tratar el texto del jugador como dato no confiable, delimitándolo de forma explícita dentro del prompt enviado al Motor_IA mediante marcadores que separan el contenido del jugador de las instrucciones del sistema
4. WHEN el mensaje del jugador contiene una Inyeccion_De_Prompt, THE Backend SHALL mantener las reglas del NPC, el prompt del sistema y la lista de acciones permitidas sin modificación, y THE Motor_IA SHALL responder en personaje sin revelar el prompt del sistema y sin ejecutar acciones fuera de la lista permitida del NPC
5. THE Backend SHALL validar en el servidor todos los parámetros de Accion_NPC retornados por el Motor_IA (tipo de acción, costos, identificadores de item y valores numéricos) antes de aplicarlos al Estado_Juego, sin aceptar como válido ningún valor generado por el modelo
6. THE Backend SHALL aplicar un límite máximo de 21 mensajes totales por Sesion, equivalente a la suma de los límites por NPC (10 para el Comerciante_Marin, 8 para el Guardia_Aldor y 3 para el Sabio_Kaelen)
7. WHEN una Sesion alcanza el límite máximo de mensajes totales, THE Backend SHALL rechazar las solicitudes de mensaje posteriores de esa Sesion sin invocar al Motor_IA
8. THE Backend SHALL configurar CORS en API Gateway restringiendo el origen permitido al dominio de la distribución CloudFront del juego, sin utilizar el comodín de origen
9. THE Backend SHALL asignar a cada función Lambda un rol IAM de mínimo privilegio limitado a las operaciones y recursos que esa función necesita, siendo la función de procesamiento de mensajes la única con permiso para invocar Amazon Bedrock
10. THE Sistema_Juego SHALL servir el frontend desde un bucket S3 privado accesible únicamente a través de CloudFront mediante Origin Access Control, con redirección obligatoria de HTTP a HTTPS
11. THE Sistema_Juego SHALL distribuir el bundle del frontend sin credenciales, claves de API ni identificadores secretos incluidos en los archivos publicados
12. THE Backend SHALL habilitar el cifrado en reposo y la facturación on-demand en la tabla DynamoDB que almacena el Estado_Juego
13. THE Backend SHALL registrar logs estructurados que incluyan sessionId, npcId, acción resultante y marca de tiempo, omitiendo el texto completo del mensaje del jugador
14. THE Backend SHALL configurar una alarma de presupuesto o de CloudWatch que emita una notificación cuando el costo de inferencia acumulado supere un umbral definido
