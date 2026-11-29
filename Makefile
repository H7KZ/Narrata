.PHONY: install dev up up-app down logs verify verify-fast build docker-build

COMPOSE = docker compose -f docker-compose.local.yml
PNPM_INSTALL_FLAGS ?=

install:
	pnpm install $(PNPM_INSTALL_FLAGS)

# Postgres in Docker, api + worker + web on the host with hot reload.
dev:
	$(COMPOSE) up -d --wait postgres
	pnpm dev

# Postgres only (what `pnpm dev` needs).
up:
	$(COMPOSE) up -d --wait postgres

# The whole stack from the production Dockerfiles: web :3000, api :4000.
up-app:
	$(COMPOSE) --profile app up --build

down:
	$(COMPOSE) --profile app down --remove-orphans

logs:
	$(COMPOSE) --profile app logs -f

verify:
	pnpm verify

verify-fast:
	pnpm verify:fast

build:
	pnpm build

# The two production images (the worker runs the api image). Build context is the repository root.
docker-build:
	docker build -f apps/api/Dockerfile -t narrata/api:local .
	docker build -f apps/web/Dockerfile -t narrata/web:local .
