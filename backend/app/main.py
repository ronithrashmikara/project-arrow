import os
from contextlib import closing

from fastapi import Depends, FastAPI
from fastapi.responses import JSONResponse

from app.common.database import get_connection
from app.common.logger import logger
from app.auth.middleware import enforce_auth
from app.auth.endpoint_policy import enforce_endpoint
from app.ops.monitoring import metrics, monitor_requests
from app.auth.routes import router as auth_router
from app.classifier.routes import router as classifier_router

from app.factors.routes import router as factors_router
from app.ghg.routes import router as ghg_router
from app.admin.routes import router as admin_router
from app.peer_groups.routes import router as peer_groups_router
from app.audit.routes import router as audit_router

from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(
    title="Project Arrow API",
    version="0.1.0",
    dependencies=[Depends(enforce_endpoint)]
)

app.middleware("http")(enforce_auth)
app.middleware("http")(monitor_requests)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip() for origin in os.getenv(
            "ARROW_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",") if origin.strip()
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

def database_status():
    try:
        with closing(get_connection()) as connection:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
        return "ok"
    except Exception:
        logger.warning("Database health check failed")
        return "down"


@app.get("/health")
def health():
    return {"status": "ok", "project": "Project Arrow", "database": database_status()}


@app.get("/ready")
def ready():
    status = database_status()
    return JSONResponse(
        {"status": "ok" if status == "ok" else "unavailable", "database": status},
        status_code=200 if status == "ok" else 503,
    )


@app.get("/ops/metrics")
def monitoring_metrics():
    return metrics.snapshot()


app.include_router(factors_router)
app.include_router(ghg_router)
app.include_router(admin_router)
app.include_router(peer_groups_router)
app.include_router(audit_router)
app.include_router(auth_router)

app.include_router(classifier_router)
