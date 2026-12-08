"""Narrow type surface for the optional desktop notification channel."""

def notify(
    *,
    title: str,
    message: str,
    app_name: str,
    timeout: int,
) -> None: ...
