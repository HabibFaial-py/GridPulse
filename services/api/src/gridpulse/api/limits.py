"""Bound public request bodies and request rates without external infrastructure."""

import asyncio
from collections import OrderedDict
from time import monotonic

from gridpulse.api.errors import error_response

MAX_BODY = 65536
BODY_TIMEOUT_SECONDS = 10


class RequestLimits:
    def __init__(self, app):
        self.app = app
        self.peers = OrderedDict()
        self.started = monotonic()
        self.total = 0

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        method, path = scope["method"], scope["path"]
        guarded = path.startswith("/api/v1/") and (
            method in {"POST", "PATCH", "PUT", "DELETE"} or path.endswith("/twin")
        )
        if guarded:
            now = monotonic()
            if now - self.started >= 60:
                self.started, self.total = now, 0
            client = scope.get("client")
            peer = client[0] if client else "unknown"
            since, count = self.peers.get(peer, (now, 0))
            if now - since >= 60:
                since, count = now, 0
            if count >= 45 or self.total >= 240:
                await error_response(
                    429, "rate_limited", "Too many requests. Retry shortly.", {"Retry-After": "60"}
                )(scope, receive, send)
                return
            self.peers[peer] = (since, count + 1)
            self.peers.move_to_end(peer)
            if len(self.peers) > 2048:
                self.peers.popitem(last=False)
            self.total += 1
        if method in {"POST", "PATCH", "PUT"}:
            size = 0
            chunks = []
            try:
                async with asyncio.timeout(BODY_TIMEOUT_SECONDS):
                    while True:
                        message = await receive()
                        if message["type"] == "http.disconnect":
                            return
                        chunk = message.get("body", b"")
                        size += len(chunk)
                        if size > MAX_BODY:
                            break
                        if chunk:
                            chunks.append(chunk)
                        if not message.get("more_body", False):
                            break
            except TimeoutError:
                await error_response(408, "body_timeout", "Request body took too long.")(
                    scope, receive, send
                )
                return
            if size > MAX_BODY:
                await error_response(413, "body_too_large", "Request exceeds 64 KiB.")(
                    scope, receive, send
                )
                return
            sent = False

            async def bounded_receive():
                nonlocal sent
                if sent:
                    return await receive()
                sent = True
                return {"type": "http.request", "body": b"".join(chunks), "more_body": False}

            await self.app(scope, bounded_receive, send)
        else:
            await self.app(scope, receive, send)
