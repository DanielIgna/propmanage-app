import asyncio
import sys
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import photo3d  # noqa: E402

IMG = "data:image/jpeg;base64,/9j/AAAA"


def client(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def run(coro):
    return asyncio.run(coro)


def test_missing_key_is_unavailable(monkeypatch):
    monkeypatch.delenv("MESHY_API_KEY", raising=False)
    with pytest.raises(photo3d.Photo3DUnavailable):
        run(photo3d.create_task(IMG, client(lambda r: httpx.Response(200, json={"result": "abcdefgh-1"}))))


def test_create_task_sends_image_and_returns_id(monkeypatch):
    monkeypatch.setenv("MESHY_API_KEY", "k")
    seen = {}

    def h(req):
        seen["auth"] = req.headers["authorization"]
        seen["url"] = str(req.url)
        seen["body"] = req.read()
        return httpx.Response(202, json={"id": "0193-task-abcd", "status": "PENDING"})

    assert run(photo3d.create_task(IMG, client(h))) == "0193-task-abcd"
    assert seen["auth"] == "Bearer k" and seen["url"].endswith("/openapi/v2/image-to-3d")
    assert b'"texture_model"' in seen["body"] and b"should_texture" in seen["body"]


@pytest.mark.parametrize("img", ["http://x/a.jpg", "data:text/html;base64,AAAA", 5, "data:image/png;base64,<script>"])
def test_bad_image_rejected(monkeypatch, img):
    monkeypatch.setenv("MESHY_API_KEY", "k")
    with pytest.raises(photo3d.Photo3DError):
        run(photo3d.create_task(img, client(lambda r: httpx.Response(500))))


def test_create_task_errors(monkeypatch):
    monkeypatch.setenv("MESHY_API_KEY", "k")
    with pytest.raises(photo3d.Photo3DUnavailable):
        run(photo3d.create_task(IMG, client(lambda r: httpx.Response(401))))
    with pytest.raises(photo3d.Photo3DError, match="Creditele"):
        run(photo3d.create_task(IMG, client(lambda r: httpx.Response(402))))
    with pytest.raises(photo3d.Photo3DError, match="respins") as e:
        run(photo3d.create_task(IMG, client(lambda r: httpx.Response(403))))
    assert not isinstance(e.value, photo3d.Photo3DUnavailable)
    with pytest.raises(photo3d.Photo3DError, match="ocupat"):
        run(photo3d.create_task(IMG, client(lambda r: httpx.Response(429))))


def test_get_task_normalizes_and_filters_urls(monkeypatch):
    monkeypatch.setenv("MESHY_API_KEY", "k")
    ok = {"status": "SUCCEEDED", "progress": 100, "output": {"model_urls": {"glb": "https://assets.meshy.ai/x/model.glb"}}}
    seen = {}

    def h(req):
        seen["url"] = str(req.url)
        return httpx.Response(200, json=ok)

    t = run(photo3d.get_task("0193-task-abcd", client(h)))
    assert seen["url"].endswith("/openapi/v2/tasks/0193-task-abcd")
    assert t == {"status": "SUCCEEDED", "progress": 100, "glb_url": "https://assets.meshy.ai/x/model.glb", "error": None}
    evil = {"status": "SUCCEEDED", "model_urls": {"glb": "https://evil.com/meshy.ai.glb"}}
    assert run(photo3d.get_task("0193-task-abcd", client(lambda r: httpx.Response(200, json=evil))))["glb_url"] is None
    bad = {"status": "FAILED", "progress": "x", "task_error": {"message": "nope"}}
    t = run(photo3d.get_task("0193-task-abcd", client(lambda r: httpx.Response(200, json=bad))))
    assert t["status"] == "FAILED" and t["progress"] == 0 and t["error"] == "nope"
    with pytest.raises(photo3d.Photo3DError):
        run(photo3d.get_task("../../etc", client(lambda r: httpx.Response(200, json=ok))))


def test_download_limits():
    data = b"x" * 100
    assert run(photo3d.download("https://assets.meshy.ai/m.glb", client(lambda r: httpx.Response(200, content=data)))) == data
    with pytest.raises(photo3d.Photo3DError, match="depășește"):
        run(photo3d.download("https://assets.meshy.ai/m.glb", client(lambda r: httpx.Response(200, content=data)), max_bytes=50))
    with pytest.raises(photo3d.Photo3DError):
        run(photo3d.download("http://assets.meshy.ai/m.glb", client(lambda r: httpx.Response(200, content=data))))
    with pytest.raises(photo3d.Photo3DError):
        run(photo3d.download("https://assets.meshy.ai/m.glb", client(lambda r: httpx.Response(302))))
