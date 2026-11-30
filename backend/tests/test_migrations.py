from alembic import command
from alembic.config import Config

from app.db import ROOT, connect, migrate


def test_existing_conversation_gets_default_tutor_style(tmp_path):
    engine, _ = connect(tmp_path)
    config = Config()
    config.set_main_option("script_location", str(ROOT / "backend" / "migrations"))
    try:
        with engine.begin() as connection:
            config.attributes["connection"] = connection
            command.upgrade(config, "0001")
            connection.exec_driver_sql(
                "INSERT INTO conversations (id, mode, name, description, tags, position, archived, deleted, created) "
                "VALUES (1, 'materiais', 'Aula', '', '[]', 0, 0, 0, '2026-11-30T10:00:00+00:00')"
            )
        migrate(engine)
        with engine.connect() as connection:
            assert connection.exec_driver_sql("SELECT pedagogy FROM conversations WHERE id=1").scalar() == "professor"
            assert not connection.exec_driver_sql("PRAGMA foreign_key_check").all()
    finally:
        engine.dispose()
