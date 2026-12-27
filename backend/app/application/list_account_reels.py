import re

from ..domain.entities import InstagramReelPage
from ..domain.errors import InstagramAccountsDisabledError, InstagramLookupInvalidError
from ..domain.ports import InstagramAccounts

# Instagram's own rule: letters, digits, dots and underscores, 30 at most.
# Both patterns are also the injection guard: the values are placed inside a
# Graph API field expression, so nothing with its syntax may get through.
_USERNAME = re.compile(r"[A-Za-z0-9._]{1,30}", re.ASCII)
_CURSOR = re.compile(r"[A-Za-z0-9_=-]{1,512}", re.ASCII)


class ListAccountReelsUseCase:
    """The reels among an Instagram account's latest posts."""

    def __init__(self, *, accounts: InstagramAccounts) -> None:
        self._accounts = accounts

    async def execute(self, username: str, *, posts: int, cursor: str | None = None) -> InstagramReelPage:
        # Off by default, until the owner sets the Meta credentials.
        if not self._accounts.enabled:
            raise InstagramAccountsDisabledError()
        name = username.strip().removeprefix("@")
        if not _USERNAME.fullmatch(name):
            raise InstagramLookupInvalidError("That isn't an Instagram account name.")
        if cursor is not None and not _CURSOR.fullmatch(cursor):
            raise InstagramLookupInvalidError("That page of results doesn't exist.")
        return await self._accounts.recent_reels(name.lower(), posts=posts, cursor=cursor)
