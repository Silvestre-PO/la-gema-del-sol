#!/usr/bin/env bash
set -e

echo "╔══════════════════════════════════════════════════╗"
echo "║   La Gema del Sol — Deploy                       ║"
echo "╚══════════════════════════════════════════════════╝"
echo ""

STACK_NAME="${STACK_NAME:-LaGemaDelSol}"

# ─────────────────────────────────────────────────────────────
# 1. SAM Build
# ─────────────────────────────────────────────────────────────
echo "▶ [1/4] sam build"
sam build

# ─────────────────────────────────────────────────────────────
# 2. SAM Deploy
# ─────────────────────────────────────────────────────────────
echo "▶ [2/4] sam deploy --stack-name $STACK_NAME"
sam deploy --no-confirm-changeset --stack-name "$STACK_NAME"

# ─────────────────────────────────────────────────────────────
# 3. Leer outputs del stack
# ─────────────────────────────────────────────────────────────
echo "▶ [3/4] Leyendo outputs del stack..."

API_URL=$(aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" \
  --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" \
  --output text)

BUCKET_NAME=$(aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" \
  --query "Stacks[0].Outputs[?OutputKey=='FrontendBucketName'].OutputValue" \
  --output text)

CF_DOMAIN=$(aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" \
  --query "Stacks[0].Outputs[?OutputKey=='CloudFrontDomain'].OutputValue" \
  --output text)

# Obtener el Distribution ID a partir del dominio
DIST_ID=$(aws cloudfront list-distributions \
  --query "DistributionList.Items[?DomainName=='${CF_DOMAIN}'].Id" \
  --output text)

if [ -z "$BUCKET_NAME" ] || [ "$BUCKET_NAME" = "None" ]; then
  echo "❌ Error: No se pudo leer FrontendBucketName del stack."
  exit 1
fi

if [ -z "$DIST_ID" ] || [ "$DIST_ID" = "None" ]; then
  echo "❌ Error: No se pudo determinar el CloudFront Distribution ID."
  exit 1
fi

echo "   API URL:        $API_URL"
echo "   Bucket:         $BUCKET_NAME"
echo "   CloudFront:     $CF_DOMAIN"
echo "   Distribution:   $DIST_ID"

# ─────────────────────────────────────────────────────────────
# 4. Sync frontend a S3 + invalidación CloudFront
# ─────────────────────────────────────────────────────────────
echo "▶ [4/4] Sync frontend/dist/ → s3://$BUCKET_NAME/"
aws s3 sync frontend/dist/ "s3://${BUCKET_NAME}/" --delete

echo "   Creando invalidación de CloudFront..."
aws cloudfront create-invalidation \
  --distribution-id "$DIST_ID" \
  --paths "/*" \
  --output text > /dev/null

echo ""
echo "══════════════════════════════════════════════════════"
echo "✅ Deploy completo."
echo ""
echo "🎮 Juego disponible en: https://${CF_DOMAIN}"
echo "🔗 API endpoint:        ${API_URL}"
echo "══════════════════════════════════════════════════════"
