#!/usr/bin/env bash
set -e

STACK_NAME="${STACK_NAME:-LaGemaDelSol}"

echo "▶ Leyendo outputs del stack $STACK_NAME..."

BUCKET_NAME=$(aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" \
  --query "Stacks[0].Outputs[?OutputKey=='FrontendBucketName'].OutputValue" \
  --output text)

CF_DOMAIN=$(aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" \
  --query "Stacks[0].Outputs[?OutputKey=='CloudFrontDomain'].OutputValue" \
  --output text)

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

echo "   Bucket:       $BUCKET_NAME"
echo "   Distribution: $DIST_ID"

echo "▶ Sync frontend/dist/ → s3://$BUCKET_NAME/"
aws s3 sync frontend/dist/ "s3://${BUCKET_NAME}/" --delete

echo "▶ Invalidando cache de CloudFront..."
aws cloudfront create-invalidation \
  --distribution-id "$DIST_ID" \
  --paths "/*" \
  --output text > /dev/null

echo "✅ Frontend desplegado: https://${CF_DOMAIN}"
