"""FastAPI application factory."""

import asyncio
import json
import logging
from importlib.metadata import version
from time import perf_counter

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from gridpulse.api import agent, bills
from gridpulse.api.accounts import router as account_router
from gridpulse.api.analysis import router as analysis_router
from gridpulse.api.automation import router as automation_router
from gridpulse.api.errors import ErrorResponse, error_response, register_error_handlers
from gridpulse.api.guide import router as guide_router
from gridpulse.api.investment import router as investment_router
from gridpulse.api.limits import RequestLimits
from gridpulse.api.routes import router
from gridpulse.api.twin import TwinCache
from gridpulse.api.twin import router as twin_router
from gridpulse.core.config import Settings
from gridpulse.integrations.brevo import BrevoClient
from gridpulse.integrations.open_meteo import WeatherProvider
from gridpulse.repositories.supabase import CloudError, SupabaseRepository

VERSION = version("gridpulse")
logger = logging.getLogger("uvicorn.error").getChild("gridpulse")


class Health(BaseModel):
    status: str
    version: str


def create_app(settings: Settings | None = None) -> CORSMiddleware:
    settings = settings or Settings()
    logger.setLevel(settings.log_level)
    app = FastAPI(
        title="GridPulse AI API",
        version=VERSION,
        description="Advisory energy platform. The reference household uses synthetic data.",
        responses={500: {"model": ErrorResponse, "description": "Unexpected server error"}},
    )
    register_error_handlers(app)
    app.include_router(router)
    app.include_router(analysis_router)
    app.include_router(guide_router)
    app.include_router(investment_router)
    app.include_router(automation_router)
    app.include_router(account_router)
    app.include_router(bills.router)
    app.include_router(agent.router)
    agent.initialize(app, settings)
    app.include_router(twin_router)
    app.state.cloud = SupabaseRepository(settings)
    app.state.brevo = BrevoClient(
        settings.brevo_api_key.get_secret_value(),
        settings.brevo_sender_email,
        settings.brevo_sender_name,
        settings.brevo_reply_to_email,
    )
    app.state.twin = TwinCache()
    app.state.weather = WeatherProvider(settings.weather_cache_seconds, settings.weather_cache_dir)
    app.state.history_cache = settings.history_cache
    app.state.analysis_slots = asyncio.Semaphore(settings.analysis_concurrency)

    @app.exception_handler(CloudError)
    async def cloud_error(_request: Request, exc: CloudError):
        return error_response(
            exc.status, "cloud_unavailable" if exc.status >= 500 else "account_error", str(exc)
        )

    @app.middleware("http")
    async def log_request(request: Request, call_next):
        started = perf_counter()
        try:
            response = await call_next(request)
        except Exception:
            logger.exception(json.dumps({"event": "request_failed", "method": request.method}))
            response = error_response(500, "internal_error", "Unexpected server error")
        route = request.scope.get("route")
        logger.info(
            json.dumps(
                {
                    "event": "request_completed",
                    "method": request.method,
                    "route": getattr(route, "path", None),
                    "status": response.status_code,
                    "duration_ms": round((perf_counter() - started) * 1000, 2),
                }
            )
        )
        return response

    @app.get("/health", tags=["Operations"])
    def health() -> Health:
        return Health(status="ok", version=VERSION)

    return CORSMiddleware(
        RequestLimits(app),
        allow_origins=list(settings.cors_origins),
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
        allow_headers=["Authorization"],
    )
