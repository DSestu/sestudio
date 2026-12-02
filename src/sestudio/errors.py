"""Errors the web layer turns into a 400 response."""

from __future__ import annotations


class Invalid(ValueError):
    """The request names something that does not exist or cannot be done."""
