#!/bin/sh
set -eu
# A fixed single-node local layout. Existing nonzero layouts are left intact.
if /garage layout show | grep -q 'Current cluster layout version: 0'; then
  node_id=$(/garage node id | cut -d@ -f1)
  /garage layout assign -z local -c 1G "$node_id" >/dev/null
  /garage layout apply --version 1 >/dev/null
fi
if ! /garage key info "$S3_ACCESS_KEY_ID" >/dev/null 2>&1; then
  /garage key import "$S3_ACCESS_KEY_ID" "$S3_SECRET_ACCESS_KEY" -n mcr-local-api --yes >/dev/null
fi
for bucket in condition-photos client-documents vehicle-documents signatures contract-pdfs incoming; do
  if ! /garage bucket info "$bucket" >/dev/null 2>&1; then
    /garage bucket create "$bucket" >/dev/null
  fi
  /garage bucket allow --read --write "$bucket" --key "$S3_ACCESS_KEY_ID" >/dev/null
done
# Garage exposes lifecycle configuration through S3 using the bucket write grant.
# The pinned Alpine initializer does not ship an S3 signing client.
if ! command -v curl >/dev/null 2>&1; then
  timeout 60 apk add --no-cache curl >/dev/null
fi
curl --fail --silent --show-error --max-time 15 --noproxy '*' \
  --aws-sigv4 'aws:amz:garage:s3' --config - \
  --request PUT --header 'Content-Type: application/xml' \
  --data-binary '<LifecycleConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
    <Rule>
      <ID>expire-incoming</ID>
      <Filter/>
      <Status>Enabled</Status>
      <Expiration><Days>1</Days></Expiration>
    </Rule>
  </LifecycleConfiguration>' \
  'http://127.0.0.1:3900/incoming?lifecycle=' <<EOF
user = "$S3_ACCESS_KEY_ID:$S3_SECRET_ACCESS_KEY"
EOF
# The browser sends PUT/GET directly to S3, on another origin. Configure only
# exact trusted origins; final buckets accept browser reads, never browser PUTs.
origins_xml=''
cors_bucket=''
revoke_cors_owner() {
  if [ -n "$cors_bucket" ]; then
    /garage bucket deny --owner "$cors_bucket" --key "$S3_ACCESS_KEY_ID" >/dev/null
  fi
}
trap revoke_cors_owner 0
for origin in $(printf '%s' "${AUTH_TRUSTED_ORIGINS:?Set trusted HTTPS origins}" | tr ',' ' '); do
  case "$origin" in
    *[!a-zA-Z0-9.:/-]*|'') printf 'Invalid storage CORS origin\n' >&2; exit 1;;
  esac
  origins_xml="$origins_xml<AllowedOrigin>$origin</AllowedOrigin>"
done
for bucket in condition-photos client-documents vehicle-documents signatures contract-pdfs incoming; do
  # Garage requires owner permission to configure CORS. Grant it only during
  # initialization, then remove it even if the configuration request fails.
  cors_bucket="$bucket"
  /garage bucket allow --owner "$bucket" --key "$S3_ACCESS_KEY_ID" >/dev/null
  methods='<AllowedMethod>GET</AllowedMethod><AllowedMethod>HEAD</AllowedMethod>'
  if [ "$bucket" = incoming ]; then methods='<AllowedMethod>PUT</AllowedMethod>'; fi
  curl --fail --silent --show-error --max-time 15 --noproxy '*' \
    --aws-sigv4 'aws:amz:garage:s3' --config - \
    --request PUT --header 'Content-Type: application/xml' \
    --data-binary "<CORSConfiguration><CORSRule>$origins_xml$methods<AllowedHeader>content-type</AllowedHeader><ExposeHeader>ETag</ExposeHeader></CORSRule></CORSConfiguration>" \
    "http://127.0.0.1:3900/$bucket?cors=" <<EOF
user = "$S3_ACCESS_KEY_ID:$S3_SECRET_ACCESS_KEY"
EOF
  revoke_cors_owner
  cors_bucket=''
done
printf 'Garage local buckets, API grants, incoming lifecycle and browser CORS configured.\n'
