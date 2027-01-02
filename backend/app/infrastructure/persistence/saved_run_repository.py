"""SavedRunRepository adapters: accounts' saved runs
(docs/backend/saved-history.md, migration `0006_saved_history`).

`SqlSavedRuns` is the deployed one (Postgres via asyncpg, SQLite in tests):
rows in `saved_runs`, the post-cancel expiry in
`accounts.saved_runs_expire_at`. `InMemorySavedRuns` is what a local
`uvicorn` without `DATABASE_URL` gets (lost on restart), and, constructed
with `enabled=False`, the "nothing is saved" stand-in for a distributed
deployment without a database.

Every query names the account: there is no read or write by run id alone,
so one account can never reach another's rows. Saving is idempotent on the
`(account_id, run_id)` unique constraint (`INSERT ... ON CONFLICT DO
NOTHING`), so a retried job or a duplicate completion never writes twice.
"""

import json
import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from ...domain.entities import (
    UPLOAD_PLATFORMS,
    SavedRun,
    SavedRunCursor,
    SavedRunFilter,
    SavedRunPage,
    SavedRunSource,
    SavedRunSummary,
    SavedRunView,
)
from ...domain.policies import (
    PAID_SUBSCRIPTION_STATUSES,
    SUBSCRIPTION_RENEWAL_GRACE,
    UNSETTLED_SUBSCRIPTION_STATUSES,
)
from ..config import Settings
from .database import Database, as_utc
from .schema import accounts, billing_accounts, saved_runs


def _result_bytes(result: dict) -> int:
    return len(json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


def _summary(row) -> SavedRunSummary:
    return SavedRunSummary(
        run_id=row.run_id,
        title=row.title,
        summary_snippet=row.summary_snippet,
        source=SavedRunSource.from_dict(row.source),
        completeness=row.completeness,
        created_at=as_utc(row.created_at),
        saved_id=row.id,
        thumbnail=row.thumbnail,
    )


def _full(row) -> SavedRun:
    return SavedRun(
        run_id=row.run_id,
        account_id=row.account_id,
        title=row.title,
        summary_snippet=row.summary_snippet,
        source=SavedRunSource.from_dict(row.source),
        result=row.result,
        completeness=row.completeness,
        created_at=as_utc(row.created_at),
        saved_id=row.id,
        thumbnail=row.thumbnail,
    )


_LIGHT_COLUMNS = (
    saved_runs.c.id,
    saved_runs.c.run_id,
    saved_runs.c.title,
    saved_runs.c.summary_snippet,
    saved_runs.c.source,
    saved_runs.c.completeness,
    saved_runs.c.created_at,
    saved_runs.c.thumbnail,
)


def _view_conditions(view: SavedRunView) -> list:
    """`SavedRunView.matches` as SQL. The account's own rows are found by
    index first, so these only ever look at one person's list."""
    conditions = []
    platform = saved_runs.c.source["platform"].as_string()
    if view.source is SavedRunFilter.FILES:
        conditions.append(
            or_(saved_runs.c.source["source_kind"].as_string() == "file", platform.in_(UPLOAD_PLATFORMS))
        )
    elif view.source is not SavedRunFilter.ALL:
        conditions.append(platform == view.source.value)
    if view.terms:
        text = func.lower(saved_runs.c.title + "\n" + func.coalesce(saved_runs.c.summary_snippet, ""))
        # autoescape: a typed % or _ is that character, not a wildcard.
        conditions.extend(text.contains(term, autoescape=True) for term in view.terms)
    return conditions


class SqlSavedRuns:
    def __init__(self, settings: Settings, database: Database) -> None:
        self._settings = settings
        self._db = database

    @property
    def enabled(self) -> bool:
        return self._db.enabled

    def _insert(self):
        return postgres_insert if self._db.dialect == "postgresql" else sqlite_insert

    def _locked(self, query):
        # Row locks are Postgres-only; SQLite serialises writers anyway.
        return query.with_for_update() if self._db.dialect == "postgresql" else query

    def _beyond(self, account_id: str, keep: int):
        """Deletes all but the account's newest `keep` runs, in list order."""
        statement = delete(saved_runs).where(saved_runs.c.account_id == account_id)
        if keep <= 0:
            return statement
        newest = (
            select(saved_runs.c.id)
            .where(saved_runs.c.account_id == account_id)
            .order_by(saved_runs.c.created_at.desc(), saved_runs.c.id.desc())
            .limit(keep)
        )
        return statement.where(saved_runs.c.id.not_in(newest))

    async def save(self, run: SavedRun, *, keep: Optional[int] = None, expire_at: Optional[datetime] = None) -> bool:
        statement = (
            self._insert()(saved_runs)
            .values(
                id=run.saved_id or str(uuid.uuid4()),
                account_id=run.account_id,
                run_id=run.run_id,
                title=run.title[:500],
                summary_snippet=(run.summary_snippet or None) and run.summary_snippet[:400],
                completeness=run.completeness,
                source=run.source.to_dict(),
                result=run.result,
                result_bytes=_result_bytes(run.result),
                thumbnail=run.thumbnail or None,
                created_at=run.created_at,
            )
            .on_conflict_do_nothing(index_elements=["account_id", "run_id"])
        )
        async with self._db.connect() as conn:
            if keep is None:
                return (await conn.execute(statement)).rowcount == 1
            # The account row is locked first, so two runs finishing together
            # are counted one after the other, and never against a purge.
            account = (
                await conn.execute(
                    self._locked(select(accounts.c.saved_runs_expire_at).where(accounts.c.id == run.account_id))
                )
            ).first()
            before = await self._count(conn, run.account_id)
            if (await conn.execute(statement)).rowcount != 1:
                return False
            if account is not None and account.saved_runs_expire_at is None:
                if before > keep:
                    await conn.execute(
                        update(accounts).where(accounts.c.id == run.account_id).values(saved_runs_expire_at=expire_at)
                    )
                elif before == keep:
                    await conn.execute(self._beyond(run.account_id, keep))
        return True

    async def list_page(
        self,
        account_id: str,
        *,
        limit: int,
        after: Optional[SavedRunCursor] = None,
        view: SavedRunView = SavedRunView(),
    ) -> SavedRunPage:
        created_at, saved_id = saved_runs.c.created_at, saved_runs.c.id
        query = select(*_LIGHT_COLUMNS).where(saved_runs.c.account_id == account_id, *_view_conditions(view))
        if after is not None:
            same_moment = created_at == after.created_at
            query = query.where(
                or_(created_at > after.created_at, and_(same_moment, saved_id > after.saved_id))
                if view.oldest_first
                else or_(created_at < after.created_at, and_(same_moment, saved_id < after.saved_id))
            )
        order = (created_at, saved_id) if view.oldest_first else (created_at.desc(), saved_id.desc())
        query = query.order_by(*order).limit(limit + 1)
        async with self._db.connect() as conn:
            rows = (await conn.execute(query)).all()
        items = [_summary(row) for row in rows[:limit]]
        cursor = None
        if len(rows) > limit and items:
            last = items[-1]
            cursor = SavedRunCursor(created_at=last.created_at, saved_id=last.saved_id)
        return SavedRunPage(items=items, next_cursor=cursor)

    async def get(self, account_id: str, run_id: str) -> Optional[SavedRun]:
        async with self._db.connect() as conn:
            row = (
                await conn.execute(
                    select(saved_runs).where(saved_runs.c.account_id == account_id, saved_runs.c.run_id == run_id)
                )
            ).first()
        return _full(row) if row is not None else None

    async def delete(self, account_id: str, run_id: str) -> bool:
        async with self._db.connect() as conn:
            gone = await conn.execute(
                delete(saved_runs).where(saved_runs.c.account_id == account_id, saved_runs.c.run_id == run_id)
            )
        return gone.rowcount == 1

    async def delete_all(self, account_id: str) -> int:
        async with self._db.connect() as conn:
            gone = await conn.execute(delete(saved_runs).where(saved_runs.c.account_id == account_id))
        return int(gone.rowcount or 0)

    async def expiry(self, account_id: str) -> Optional[datetime]:
        async with self._db.connect() as conn:
            value = await conn.scalar(select(accounts.c.saved_runs_expire_at).where(accounts.c.id == account_id))
        return as_utc(value)

    async def arm_expiry(self, account_id: str, expire_at: datetime, *, replace: bool = False) -> Optional[datetime]:
        condition = accounts.c.id == account_id
        if not replace:
            condition = and_(condition, accounts.c.saved_runs_expire_at.is_(None))
        async with self._db.connect() as conn:
            await conn.execute(update(accounts).where(condition).values(saved_runs_expire_at=expire_at))
            value = await conn.scalar(select(accounts.c.saved_runs_expire_at).where(accounts.c.id == account_id))
        return as_utc(value)

    async def clear_expiry(self, account_id: str) -> None:
        async with self._db.connect() as conn:
            await conn.execute(
                update(accounts)
                .where(accounts.c.id == account_id, accounts.c.saved_runs_expire_at.is_not(None))
                .values(saved_runs_expire_at=None)
            )

    async def accounts_to_arm(self, now: datetime, *, limit: int, keep: int = 0) -> list[str]:
        # The SQL half of `policies.subscription_has_ended`, so paid accounts
        # are never scanned (they would crowd out the ones that need it);
        # the caller re-checks each candidate with the policy itself.
        status = billing_accounts.c.status
        not_paid = or_(
            billing_accounts.c.account_id.is_(None),
            status.is_(None),
            status.not_in(sorted(PAID_SUBSCRIPTION_STATUSES | UNSETTLED_SUBSCRIPTION_STATUSES)),
            and_(
                status.in_(sorted(PAID_SUBSCRIPTION_STATUSES)),
                billing_accounts.c.current_period_end.is_not(None),
                billing_accounts.c.current_period_end < now - SUBSCRIPTION_RENEWAL_GRACE,
            ),
        )
        # More than `keep`: there is a row after the first `keep` of them.
        has_more = (
            select(saved_runs.c.id)
            .where(saved_runs.c.account_id == accounts.c.id)
            .correlate(accounts)
            .offset(max(0, keep))
            .limit(1)
            .exists()
        )
        query = (
            select(accounts.c.id)
            .select_from(accounts.outerjoin(billing_accounts, billing_accounts.c.account_id == accounts.c.id))
            .where(
                accounts.c.saved_runs_expire_at.is_(None),
                accounts.c.purge_at.is_(None),
                # Complimentary Plus is on the paid plan without Stripe.
                accounts.c.complimentary_plus.is_(False),
                has_more,
                not_paid,
            )
            .order_by(accounts.c.id)
            .limit(limit)
        )
        async with self._db.connect() as conn:
            rows = (await conn.execute(query)).all()
        return [row.id for row in rows]

    async def expired_accounts(self, now: datetime, *, limit: int) -> list[str]:
        async with self._db.connect() as conn:
            rows = (
                await conn.execute(
                    select(accounts.c.id)
                    .where(
                        accounts.c.saved_runs_expire_at.is_not(None),
                        accounts.c.saved_runs_expire_at <= now,
                        accounts.c.purge_at.is_(None),
                    )
                    .order_by(accounts.c.saved_runs_expire_at)
                    .limit(limit)
                )
            ).all()
        return [row.id for row in rows]

    async def purge_expired(self, account_id: str, now: datetime, *, keep: int = 0) -> int:
        async with self._db.connect() as conn:
            due = await conn.scalar(
                self._locked(
                    select(accounts.c.id).where(
                        accounts.c.id == account_id,
                        accounts.c.saved_runs_expire_at.is_not(None),
                        accounts.c.saved_runs_expire_at <= now,
                        accounts.c.purge_at.is_(None),
                    )
                )
            )
            if due is None:
                return 0
            gone = await conn.execute(self._beyond(account_id, keep))
            await conn.execute(update(accounts).where(accounts.c.id == account_id).values(saved_runs_expire_at=None))
        return int(gone.rowcount or 0)

    async def count(self, account_id: str) -> int:
        async with self._db.connect() as conn:
            return await self._count(conn, account_id)

    async def _count(self, conn, account_id: str) -> int:
        value = await conn.scalar(
            select(func.count()).select_from(saved_runs).where(saved_runs.c.account_id == account_id)
        )
        return int(value or 0)


class InMemorySavedRuns:
    """Process-local saved runs, same semantics as the SQL adapter. The
    deletion hold and the billing state it cannot see on its own come from
    the in-memory account directory (`pending`) when one is given; the
    application re-checks the paid-plan rule for `accounts_to_arm`."""

    def __init__(self, settings: Settings, *, enabled: bool = True, accounts=None) -> None:
        self._settings = settings
        self._enabled = enabled
        self._accounts = accounts
        self._rows: dict[str, dict[str, SavedRun]] = {}
        self._expiry: dict[str, datetime] = {}

    @property
    def enabled(self) -> bool:
        return self._enabled

    def _pending(self, account_id: str) -> bool:
        return self._accounts is not None and self._accounts.is_pending(account_id)

    async def save(self, run: SavedRun, *, keep: Optional[int] = None, expire_at: Optional[datetime] = None) -> bool:
        mine = self._rows.setdefault(run.account_id, {})
        if run.run_id in mine:
            return False
        before = len(mine)
        mine[run.run_id] = SavedRun(**{**run.__dict__, "saved_id": run.saved_id or str(uuid.uuid4())})
        if keep is not None and run.account_id not in self._expiry:
            if before > keep and expire_at is not None:
                self._expiry[run.account_id] = expire_at
            elif before == keep:
                self._keep_newest(run.account_id, keep)
        return True

    def _keep_newest(self, account_id: str, keep: int) -> int:
        """Drops all but the account's newest `keep` runs, in list order."""
        mine = self._rows.get(account_id, {})
        newest_first = sorted(mine.values(), key=lambda r: (r.created_at, r.saved_id), reverse=True)
        beyond = newest_first[max(0, keep) :]
        for row in beyond:
            del mine[row.run_id]
        return len(beyond)

    async def list_page(
        self,
        account_id: str,
        *,
        limit: int,
        after: Optional[SavedRunCursor] = None,
        view: SavedRunView = SavedRunView(),
    ) -> SavedRunPage:
        rows = [
            r
            for r in self._rows.get(account_id, {}).values()
            if view.matches(title=r.title, summary_snippet=r.summary_snippet, source=r.source)
        ]
        rows.sort(key=lambda r: (r.created_at, r.saved_id), reverse=not view.oldest_first)
        if after is not None:
            edge = (after.created_at, after.saved_id)
            rows = [
                r
                for r in rows
                if ((r.created_at, r.saved_id) > edge if view.oldest_first else (r.created_at, r.saved_id) < edge)
            ]
        items = [
            SavedRunSummary(
                run_id=r.run_id,
                title=r.title,
                summary_snippet=r.summary_snippet,
                source=r.source,
                completeness=r.completeness,
                created_at=r.created_at,
                saved_id=r.saved_id,
                thumbnail=r.thumbnail,
            )
            for r in rows[:limit]
        ]
        cursor = None
        if len(rows) > limit and items:
            cursor = SavedRunCursor(created_at=items[-1].created_at, saved_id=items[-1].saved_id)
        return SavedRunPage(items=items, next_cursor=cursor)

    async def get(self, account_id: str, run_id: str) -> Optional[SavedRun]:
        return self._rows.get(account_id, {}).get(run_id)

    async def delete(self, account_id: str, run_id: str) -> bool:
        return self._rows.get(account_id, {}).pop(run_id, None) is not None

    async def delete_all(self, account_id: str) -> int:
        return len(self._rows.pop(account_id, {}))

    async def expiry(self, account_id: str) -> Optional[datetime]:
        return self._expiry.get(account_id)

    async def arm_expiry(self, account_id: str, expire_at: datetime, *, replace: bool = False) -> Optional[datetime]:
        if replace or account_id not in self._expiry:
            self._expiry[account_id] = expire_at
        return self._expiry[account_id]

    async def clear_expiry(self, account_id: str) -> None:
        self._expiry.pop(account_id, None)

    async def accounts_to_arm(self, now: datetime, *, limit: int, keep: int = 0) -> list[str]:
        candidates = [
            account_id
            for account_id, rows in sorted(self._rows.items())
            if len(rows) > max(0, keep) and account_id not in self._expiry and not self._pending(account_id)
        ]
        return candidates[:limit]

    async def expired_accounts(self, now: datetime, *, limit: int) -> list[str]:
        due = sorted(
            (expire_at, account_id)
            for account_id, expire_at in self._expiry.items()
            if expire_at <= now and not self._pending(account_id)
        )
        return [account_id for _, account_id in due[:limit]]

    async def purge_expired(self, account_id: str, now: datetime, *, keep: int = 0) -> int:
        expire_at = self._expiry.get(account_id)
        if expire_at is None or expire_at > now or self._pending(account_id):
            return 0
        del self._expiry[account_id]
        return self._keep_newest(account_id, keep)

    async def count(self, account_id: str) -> int:
        return len(self._rows.get(account_id, {}))

    def forget_account(self, account_id: str) -> None:
        """Account removal (`InMemoryAccountDeleter`), as the SQL cascade."""
        self._rows.pop(account_id, None)
        self._expiry.pop(account_id, None)

    async def close(self) -> None:
        return None
