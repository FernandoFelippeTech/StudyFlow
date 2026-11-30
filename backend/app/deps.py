from fastapi import HTTPException, Request
from sqlalchemy import inspect

from .models import Setting


def db(request: Request):
    with request.app.state.sessions() as session:
        yield session


def get(session, model, item_id, include_deleted=False):
    item = session.get(model, item_id)
    if item is None or (getattr(item, "deleted", False) and not include_deleted):
        raise HTTPException(404, "Registro não encontrado.")
    return item


def row(item, omit=()):
    return {col.key: getattr(item, col.key) for col in inspect(type(item)).columns if col.key not in omit}


def setting(session, key, default=None):
    entry = session.get(Setting, key)
    return entry.value if entry else default
