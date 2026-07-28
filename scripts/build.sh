#!/usr/bin/env bash
set -e

echo "╔══════════════════════════════════════════════════╗"
echo "║   La Gema del Sol — Build completo               ║"
echo "╚══════════════════════════════════════════════════╝"
echo ""

STACK_NAME="${STACK_NAME:-LaGemaDelSol}"

# 1. Instalación limpia de dependencias
echo "▶ [1/7] npm ci — instalación limpia"
npm ci

# 2. Verificación de tipos
echo "▶ [2/7] TypeScript typecheck"
npm run typecheck

# 3. Tests
echo "▶ [3/7] Ejecutando tests"
npm test

# 4. Generación de assets procedurales
echo "▶ [4/7] Generando assets procedurales"
node tools/generate-assets.mjs

# 5. Generación de tilemaps
echo "▶ [5/7] Generando tilemaps"
node tools/generate-tilemaps.mjs

# 6. Build del backend
echo "▶ [6/7] Build backend → backend/dist/"
npx tsup --config backend/tsup.config.ts

# 7. Build del frontend
# Si el stack existe, inyectar VITE_API_BASE_URL automáticamente
if [ -z "${VITE_API_BASE_URL:-}" ]; then
  API_URL=$(aws cloudformation describe-stacks \
    --stack-name "$STACK_NAME" \
    --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" \
    --output text 2>/dev/null || echo "")
  if [ -n "$API_URL" ] && [ "$API_URL" != "None" ]; then
    export VITE_API_BASE_URL="$API_URL"
    echo "   ℹ VITE_API_BASE_URL=$VITE_API_BASE_URL (from stack outputs)"
  else
    echo "   ⚠ VITE_API_BASE_URL no definida y stack no encontrado. Frontend usará valor por defecto."
  fi
fi

echo "▶ [7/7] Build frontend → frontend/dist/"
npm run build --workspace=frontend

echo ""
echo "✅ Build completo exitoso."
