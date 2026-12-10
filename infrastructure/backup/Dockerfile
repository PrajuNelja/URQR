FROM postgres:18.7-alpine

# The official PostgreSQL Alpine image includes pg_dump/psql but not the OpenSSL CLI.
RUN apk add --no-cache openssl
