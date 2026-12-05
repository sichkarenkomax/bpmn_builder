"""Публичная страница «О программе» (6.5)."""

from __future__ import annotations

from pydantic import BaseModel


class AboutComponent(BaseModel):
    name: str
    version: str
    license: str
    url: str


class AboutGroup(BaseModel):
    title: str
    items: list[AboutComponent]


class AboutRead(BaseModel):
    name: str
    version: str
    tagline: str
    repository: str
    groups: list[AboutGroup]
    compatibility: list[str]
    built_with: list[str]
    notes: str


__all__ = ["AboutComponent", "AboutGroup", "AboutRead"]
