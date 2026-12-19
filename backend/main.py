import asyncio, json, logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles

from simulation import Simulation

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("dronex")
FRONTEND = Path(__file__).resolve().parent.parent / "frontend"

sim = Simulation()
clients = set()


async def broadcast(message):
    for ws in list(clients):
        try:
            await ws.send_text(message)
        except Exception as e:
            logger.warning("Dropping client: %s", e)
            clients.discard(ws)


async def simulation_loop():
    """Advances only while a dashboard is connected, so the demo always starts at tick 0."""
    while True:
        try:
            if clients:
                sim.update()
                await broadcast(json.dumps(sim.get_state()))
        except Exception:
            logger.exception("Simulation loop error")
        await asyncio.sleep(1)


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = asyncio.create_task(simulation_loop())
    yield
    task.cancel()


app = FastAPI(lifespan=lifespan)


@app.middleware("http")
async def revalidate_static(request, call_next):
    """Force browsers to revalidate frontend assets so updates take effect immediately."""
    response = await call_next(request)
    if request.method == "GET" and not request.url.path.startswith("/ws"):
        response.headers["Cache-Control"] = "no-cache"
    return response


@app.websocket("/ws")
async def ws_endpoint(websocket: WebSocket):
    await websocket.accept()
    if not clients:
        sim.reset()          # first viewer after an empty room always sees a fresh mission
    clients.add(websocket)
    try:
        await websocket.send_text(json.dumps(sim.get_state()))
        while True:
            raw = await websocket.receive_text()
            try:
                cmd = json.loads(raw) if len(raw) <= 2000 else None
                if isinstance(cmd, dict):
                    sim.handle_command(cmd)
                else:
                    logger.warning("Ignored command: %.80r", raw)
            except Exception:
                logger.exception("Bad command: %.200r", raw)
    except WebSocketDisconnect:
        pass
    finally:
        clients.discard(websocket)


@app.post("/reset")
async def reset():
    sim.reset()
    return {"ok": True}


# The dashboard (index.html, app.js, engine.js, scenario.json, style.css) is served from "/".
# Mounted last so /ws and /reset above take priority.
app.mount("/", StaticFiles(directory=FRONTEND, html=True), name="frontend")
