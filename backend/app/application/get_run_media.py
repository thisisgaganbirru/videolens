from ..domain.entities import Principal, Run, RunMedia, RunStatus
from ..domain.ports import RunRepository
from .get_run import GetRunUseCase


class GetRunMediaUseCase:
    """A finished run's pictures. Access, a missing run and the staleness
    check are `GetRunUseCase`'s, so this can never show what that would not."""

    def __init__(self, *, get_run: GetRunUseCase, runs: RunRepository) -> None:
        self._get_run = get_run
        self._runs = runs

    async def execute(self, run_id: str, principal: Principal) -> tuple[Run, RunMedia | None]:
        run = await self._get_run.execute(run_id, principal)
        if run.status is not RunStatus.COMPLETE:
            return run, None
        return run, await self._runs.get_media(run_id)
