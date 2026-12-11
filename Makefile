.PHONY: setup data ingest build dev api test test-browser eval serve
setup:
	uv sync --frozen
	npm ci
data:
	uv run python -m backend.download
ingest:
	uv run python -m backend.ingest
build:
	npm run build
dev:
	npm run dev
api:
	uv run uvicorn backend.app:app --host 127.0.0.1 --port 8000 --reload --reload-dir backend
serve: build
	uv run uvicorn backend.app:app --host 127.0.0.1 --port 8000
test:
	uv run pytest -q
	uv run ruff check backend tests
	npm run build
test-browser:
	PLAYWRIGHT_BROWSERS_PATH=.cache/playwright npx playwright test
eval:
	uv run python -m backend.evaluate
