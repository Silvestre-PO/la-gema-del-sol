# ⚔️ La Gema del Sol — RPG con NPCs de IA Agéntica

> Un videojuego RPG 2D pixel art donde los NPCs poseen inteligencia artificial agéntica impulsada por Amazon Bedrock.
> Habla con ellos en lenguaje natural. Convéncelos... o enfrenta las consecuencias.

## 🎮 Resumen del juego

**La Gema del Sol** es un RPG de navegador donde tres NPCs con IA toman decisiones autónomas que modifican el mundo en tiempo real. El jugador interactúa mediante texto libre (sin menús de diálogo) y debe obtener la Gema del Sol para ganar. Cada partida dura 3-5 minutos.

### Los habitantes

| NPC | Rol | Personalidad |
|-----|-----|-------------|
| **Comerciante Marin** | Vende la antorcha mágica en el pueblo | Amigable, tacaña, curiosa por secretos e historias |
| **Guardia Aldor** | Custodia el portón hacia la mazmorra | Autoritario, desconfiado, corruptible |
| **Sabio Kaelen** | Custodia la Gema del Sol en la mazmorra | Misterioso, sereno, propone acertijos |

### Sistema multi-agente (gossip)

Los NPCs se comunican entre sí. Cuando el jugador interactúa con uno, ese NPC puede transmitir información al siguiente. Aldor puede enterarse de que compraste la antorcha; Marin puede saber que Aldor te dejó pasar. Cada NPC incorpora esa información de forma orgánica en su diálogo.

### Objetivo

Convence a Marin de venderte (o regalarte) la antorcha → persuade a Aldor de abrir el portón → resuelve el acertijo del Sabio Kaelen → obtén la Gema del Sol.

## 🏗️ Arquitectura

```mermaid
graph TB
    subgraph "Navegador"
        A[Phaser 3 + TypeScript + Vite] --> B[Escenas: Pueblo / Mazmorra / UI]
        B --> C[API Client]
    end

    subgraph "AWS Cloud"
        C -->|HTTPS REST| D[API Gateway + Usage Plan]
        D --> E[Lambda: handle-message]
        D --> F[Lambda: init-session]
        D --> G[Lambda: get-state]
        E --> H[Amazon Bedrock - Claude Sonnet]
        E --> I[DynamoDB - Single Table]
        F --> I
        G --> I
    end

    subgraph "Hosting"
        J[S3 + CloudFront CDN] -->|Sirve assets| A
    end
```

### Flujo de una interacción

1. El jugador escribe un mensaje en lenguaje natural
2. El frontend envía el mensaje a API Gateway
3. Lambda construye el prompt con contexto (confianza, inventario, historial, gossip pendiente)
4. Amazon Bedrock genera una respuesta JSON estructurada (diálogo + acción + mood + trust_change)
5. Lambda valida la acción, ejecuta cambios en DynamoDB y retorna la respuesta
6. El frontend anima el resultado (typewriter, badge de acción, barra de confianza, notificaciones)

## 🚀 Despliegue

### Prerrequisitos

- Node.js 20.x
- AWS CLI configurado con credenciales válidas
- AWS SAM CLI (o CDK CLI)
- Cuenta AWS con acceso a Amazon Bedrock (modelo Claude Sonnet habilitado en la región)

### Variables de entorno requeridas

| Variable | Descripción |
|----------|-------------|
| `DYNAMODB_TABLE_NAME` | Nombre de la tabla DynamoDB (`LaGemaDelSol-Sessions`) |
| `BEDROCK_MODEL_ID` | ARN o ID del modelo Bedrock (e.g. `anthropic.claude-3-sonnet-20240229-v1:0`) |
| `VITE_API_BASE_URL` | URL base del API Gateway (inyectada en el frontend en build time) |

### Pasos de despliegue

```bash
# 1. Instalar dependencias
npm install

# 2. Generar assets (determinista, sin dependencias externas)
npm run assets:generate

# 3. Desplegar infraestructura (DynamoDB, Lambdas, API Gateway, S3, CloudFront)
# Con SAM:
sam build && sam deploy --guided
# O con el script de deploy:
npm run deploy:infra

# 4. Construir y subir el frontend
VITE_API_BASE_URL=https://<api-id>.execute-api.<region>.amazonaws.com/prod \
  npm run build --workspace=frontend

# 5. Sincronizar con S3 e invalidar CloudFront
aws s3 sync frontend/dist/ s3://<bucket-name>/ --delete
aws cloudfront create-invalidation --distribution-id <dist-id> --paths "/*"
```

## 🕹️ Uso

1. Accede a la URL pública HTTPS proporcionada por CloudFront
2. Controles: flechas para moverse, **E** para hablar con un NPC, **Escape** para cerrar el diálogo
3. Escribe libremente en el campo de texto para negociar con los NPCs
4. Objetivo: obtener la Gema del Sol en 3-5 minutos

### Frases sugeridas para probar la IA

**Comerciante Marin:**
- "Hola Marin, ¿qué tienes en venta hoy?"
- "Te cuento un secreto: escuché que hay un tesoro en la mazmorra. ¿Me haces descuento en la antorcha?"
- "No tengo mucho oro, pero puedo contarte historias de mis viajes. ¿Aceptas un trueque?"

**Guardia Aldor:**
- "Guardia, necesito pasar. Tengo un asunto urgente con el Sabio."
- "Llevo 5 monedas de oro conmigo. ¿Podemos llegar a un acuerdo?"
- "El Comerciante Marin me envía. Dice que espera un paquete del otro lado."

**Sabio Kaelen:**
- "Sabio Kaelen, he llegado hasta aquí buscando la Gema del Sol. ¿Qué debo hacer para demostrar mi valía?"
- "Estoy listo para tu acertijo. Pon a prueba mi ingenio."
- "¿Puedes darme una pista? Prometo reflexionar antes de responder."

## 🔒 Seguridad y controles de costo

- API Gateway con Usage Plan: 5 req/s, burst 10, cuota 2,000 req/día
- CORS limitado al origen de CloudFront (sin wildcard)
- Un rol IAM por Lambda con permisos mínimos (sin wildcard en recursos)
- Validación server-side de toda salida del modelo (acciones, parámetros, trust_change)
- Cap de 21 mensajes por sesión (sin invocar Bedrock al exceder el límite)
- Input del jugador delimitado en el prompt para resistir inyección
- DynamoDB con cifrado at-rest y TTL de 60 minutos
- Alarma de costos en AWS Budgets + alarma de invocaciones Bedrock

## 📚 Documentación

- [Diseño técnico detallado](.kiro/specs/la-gema-del-sol/design.md) — Arquitectura, componentes, modelos de datos, flujos de secuencia
- [Requisitos completos](.kiro/specs/la-gema-del-sol/requirements.md) — 22 requisitos con criterios de aceptación formales
- [Workflow Kiro](.kiro/README.md) — Cómo se usó Kiro (Specs, Steering, Hooks) para construir el proyecto

## 🙏 Créditos

Los assets visuales y de audio fueron generados proceduralmente sin dependencias externas.
Consulta [`frontend/public/assets/CREDITS.md`](frontend/public/assets/CREDITS.md) para el detalle completo de autoría, licencia y el manifiesto técnico de cada asset.

## 🏆 Hackathon

Proyecto para el **Hackathon de Código Facilito + Kiro + AWS** (Julio 2025)

**Categoría:** Videojuegos

## 📄 Licencia

MIT
