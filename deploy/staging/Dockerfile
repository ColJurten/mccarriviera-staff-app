# A complete-release marker, published only after the three application images.
# No credentials or seed data. VM configuration comes from this same commit.
FROM alpine:3.23.3
ARG REVISION
ARG REGISTRY
ARG API_DIGEST
ARG WEB_DIGEST
ARG MIGRATION_DIGEST
LABEL org.opencontainers.image.revision=$REVISION
RUN mkdir -p /release && printf 'API_IMAGE=%s/api@%s\nWEB_IMAGE=%s/web@%s\nMIGRATION_IMAGE=%s/migrations@%s\n' \
    "$REGISTRY" "$API_DIGEST" "$REGISTRY" "$WEB_DIGEST" "$REGISTRY" "$MIGRATION_DIGEST" > /release/images.env
COPY deploy/compose.staging.yml /release/deploy/compose.staging.yml
COPY deploy/postgres/init.sh /release/deploy/postgres/init.sh
COPY db/scripts/seed.mjs /release/deploy/staging/seed.mjs
COPY deploy/staging/*.sh /release/deploy/staging/
COPY deploy/staging/*.service deploy/staging/*.timer /release/deploy/staging/
CMD ["/bin/true"]
