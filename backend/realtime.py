"""Thread-safe in-process pub/sub broker for Server-Sent Events (SSE)."""
from __future__ import annotations

import asyncio
import json
import threading
from dataclasses import dataclass
from typing import Any


@dataclass(eq=False)
class _Subscriber:
    loop: asyncio.AbstractEventLoop
    queue: asyncio.Queue[str]


class EventBroker:
    """Broadcasts lightweight event notifications from sync threads to async SSE clients."""

    def __init__(self, max_queue_size: int = 128) -> None:
        self._lock = threading.Lock()
        self._subscribers: set[_Subscriber] = set()
        self._seq = 0
        self._max_queue_size = max_queue_size

    def current_seq(self) -> int:
        with self._lock:
            return self._seq

    def subscribe(self, loop: asyncio.AbstractEventLoop | None = None) -> _Subscriber:
        target_loop = loop or asyncio.get_running_loop()
        sub = _Subscriber(loop=target_loop, queue=asyncio.Queue(maxsize=self._max_queue_size))
        with self._lock:
            self._subscribers.add(sub)
        return sub

    def unsubscribe(self, sub: _Subscriber) -> None:
        with self._lock:
            self._subscribers.discard(sub)

    def subscriber_count(self) -> int:
        with self._lock:
            return len(self._subscribers)

    @staticmethod
    def _enqueue(queue: asyncio.Queue[str], message: str) -> None:
        if queue.full():
            try:
                queue.get_nowait()
            except asyncio.QueueEmpty:
                pass
        try:
            queue.put_nowait(message)
        except asyncio.QueueFull:
            pass

    def publish(self, event_type: str, payload: dict[str, Any] | None = None) -> int:
        """Publish an SSE notification to all connected clients without blocking callers."""
        with self._lock:
            self._seq += 1
            seq = self._seq
            targets = list(self._subscribers)
        if not targets:
            return seq
        data = json.dumps({"seq": seq, **(payload or {})}, separators=(",", ":"))
        message = f"id: {seq}\nevent: {event_type}\ndata: {data}\n\n"
        for sub in targets:
            if sub.loop.is_closed():
                self.unsubscribe(sub)
                continue
            try:
                sub.loop.call_soon_threadsafe(self._enqueue, sub.queue, message)
            except RuntimeError:
                self.unsubscribe(sub)
        return seq


broker = EventBroker()


def publish_event_change(action: str, count: int = 1) -> int:
    """Notify connected dashboards that events were created, reviewed, or cleared."""
    return broker.publish("events", {"action": action, "count": int(count)})


def publish_model_change(action: str, dataset: str = "") -> int:
    """Notify connected dashboards that active ML artifacts were retrained or reset."""
    return broker.publish("model", {"action": action, "dataset": dataset})
