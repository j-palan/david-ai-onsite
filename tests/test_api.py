from fastapi.testclient import TestClient

from backend.app import SearchRequest, app


def test_rejects_blank_query():
    import pytest
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        SearchRequest(query="   ")


def test_api_validation_and_unready_behavior():
    # Do not start real model inference; exercise routing and validation only.
    app.state.ready = False
    app.state.error = None
    app.state.clips = {}
    client = TestClient(app)
    assert client.post("/api/search", json={"query": "hello"}).status_code == 503
    assert client.post("/api/search", json={"query": "hello", "mode": "invalid"}).status_code == 422
    assert client.post("/api/search", json={"query": "hello", "limit": 10000}).status_code == 422
    assert client.get("/api/clips/unknown/audio").status_code == 404
    assert client.get("/api/clips?kind=invalid").status_code == 422
