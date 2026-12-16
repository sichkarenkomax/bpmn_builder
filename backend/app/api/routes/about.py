"""6.5: «О программе» без входа — стек, лицензии и совместимость."""

from __future__ import annotations

from app.core.config import Settings, get_settings
from app.schemas.about import AboutComponent, AboutGroup, AboutRead
from fastapi import APIRouter, Depends

router = APIRouter(tags=["about"])


@router.get("/about", response_model=AboutRead, summary="О программе")
async def about(settings: Settings = Depends(get_settings)) -> AboutRead:
    return AboutRead(
        name="FLOC — Flow Composer",
        version=settings.app_version,
        tagline="Редактор BPMN 2.0 с совместной работой, проверками и симуляцией",
        repository="https://github.com/sichkarenkomax/bpmn_builder",
        groups=[
            AboutGroup(
                title="Frontend",
                items=[
                    AboutComponent(
                        name="React",
                        version="19",
                        license="MIT",
                        url="https://react.dev",
                    ),
                    AboutComponent(
                        name="bpmn-js",
                        version="18",
                        license="MIT",
                        url="https://github.com/bpmn-io/bpmn-js",
                    ),
                    AboutComponent(
                        name="bpmn-moddle",
                        version="9",
                        license="MIT",
                        url="https://github.com/bpmn-io/bpmn-moddle",
                    ),
                    AboutComponent(
                        name="diagram-js-minimap",
                        version="5",
                        license="MIT",
                        url="https://github.com/bpmn-io/diagram-js-minimap",
                    ),
                    AboutComponent(
                        name="React Router",
                        version="7",
                        license="MIT",
                        url="https://reactrouter.com",
                    ),
                    AboutComponent(
                        name="Yjs",
                        version="13",
                        license="MIT",
                        url="https://yjs.dev",
                    ),
                    AboutComponent(
                        name="y-websocket",
                        version="3",
                        license="MIT",
                        url="https://github.com/yjs/y-websocket",
                    ),
                    AboutComponent(
                        name="camunda-bpmn-moddle",
                        version="8",
                        license="MIT",
                        url="https://github.com/camunda/camunda-bpmn-moddle",
                    ),
                ],
            ),
            AboutGroup(
                title="Backend",
                items=[
                    AboutComponent(
                        name="FastAPI",
                        version="0.115+",
                        license="MIT",
                        url="https://fastapi.tiangolo.com",
                    ),
                    AboutComponent(
                        name="Starlette",
                        version="0.4x",
                        license="BSD-3-Clause",
                        url="https://www.starlette.io",
                    ),
                    AboutComponent(
                        name="Uvicorn",
                        version="0.32+",
                        license="BSD-3-Clause",
                        url="https://www.uvicorn.org",
                    ),
                    AboutComponent(
                        name="Pydantic",
                        version="2",
                        license="MIT",
                        url="https://docs.pydantic.dev",
                    ),
                    AboutComponent(
                        name="SQLAlchemy",
                        version="2",
                        license="MIT",
                        url="https://www.sqlalchemy.org",
                    ),
                    AboutComponent(
                        name="asyncpg",
                        version="0.30+",
                        license="Apache-2.0",
                        url="https://github.com/MagicStack/asyncpg",
                    ),
                    AboutComponent(
                        name="Alembic",
                        version="1",
                        license="MIT",
                        url="https://alembic.sqlalchemy.org",
                    ),
                    AboutComponent(
                        name="redis-py",
                        version="5",
                        license="MIT",
                        url="https://github.com/redis/redis-py",
                    ),
                    AboutComponent(
                        name="lxml",
                        version="6",
                        license="BSD-3-Clause",
                        url="https://lxml.de",
                    ),
                    AboutComponent(
                        name="Pillow",
                        version="13",
                        license="MIT-CMU",
                        url="https://python-pillow.org",
                    ),
                    AboutComponent(
                        name="python-docx",
                        version="1",
                        license="MIT",
                        url="https://python-docx.readthedocs.io",
                    ),
                    AboutComponent(
                        name="openpyxl",
                        version="3",
                        license="MIT",
                        url="https://openpyxl.readthedocs.io",
                    ),
                    AboutComponent(
                        name="svglib",
                        version="1",
                        license="LGPL-3.0-or-later",
                        url="https://github.com/deeplook/svglib",
                    ),
                    AboutComponent(
                        name="ReportLab",
                        version="5",
                        license="BSD-3-Clause",
                        url="https://www.reportlab.com",
                    ),
                    AboutComponent(
                        name="NetworkX",
                        version="3",
                        license="BSD-3-Clause",
                        url="https://networkx.org",
                    ),
                    AboutComponent(
                        name="pycrdt",
                        version="0.14+",
                        license="MIT",
                        url="https://github.com/y-crdt/pycrdt",
                    ),
                    AboutComponent(
                        name="pycrdt-websocket",
                        version="0.16+",
                        license="MIT",
                        url="https://github.com/y-crdt/pycrdt-websocket",
                    ),
                    AboutComponent(
                        name="Boto3",
                        version="1",
                        license="Apache-2.0",
                        url="https://boto3.amazonaws.com/v1/documentation/api/latest/index.html",
                    ),
                    AboutComponent(
                        name="python-multipart",
                        version="0.0.34+",
                        license="Apache-2.0",
                        url="https://github.com/Kludex/python-multipart",
                    ),
                ],
            ),
        ],
        compatibility=[
            "BPMN 2.0 XML — обмен схемами с Bizagi и StormBPMN",
            "Bizagi — импорт/экспорт BPMN 2.0; товарный знак принадлежит Bizagi Ltd.",
            "StormBPMN — импорт/экспорт BPMN 2.0; товарный знак принадлежит правообладателю",
            "FLOC не аффилирован с Bizagi и StormBPMN",
        ],
        built_with=["Freebuff", "OpenCode"],
        notes=(
            "Список отражает прямые продуктовые зависимости. Полные тексты лицензий "
            "поставляются вместе с пакетами; инфраструктурные PostgreSQL и Redis "
            "лицензируются отдельно."
        ),
    )


__all__ = ["router"]
