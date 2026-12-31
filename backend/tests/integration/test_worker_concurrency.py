from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

from app.worker.job_queue import WorkerJobQueue


def test_shared_scheduler_enqueues_and_promotes_only_once():
    scope = f"synthetic:{uuid4()}"
    queue = WorkerJobQueue(
        ready_key=f"{scope}:ready",
        processing_key=f"{scope}:processing",
        retry_key=f"{scope}:retry",
        dead_key=f"{scope}:dead",
        idempotency_prefix=f"{scope}:idempotency:",
    )

    ready = Barrier(8)

    def schedule(_):
        ready.wait(timeout=10)
        return queue.enqueue(
            job_type="scheduler.session_reminders",
            payload={},
            idempotency_key="same-tick",
            delay_seconds=30,
        )

    def promote(_):
        ready.wait(timeout=10)
        return queue.promote_due_retries(now_epoch=10_000_000_000)

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(schedule, range(8)))
        assert sum(not item.replayed for item in results) == 1
        assert len({item.job_id for item in results}) == 1
        assert queue.queue_depth()["retry"] == 1
        assert sum(pool.map(promote, range(8))) == 1

    job = queue.claim_next(timeout_seconds=0)
    assert job and job.job_id == results[0].job_id
    queue.ack(job)
    assert not any(queue.queue_depth().values())
