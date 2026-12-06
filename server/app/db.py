import os
from pathlib import Path

from sqlalchemy import create_engine


def _database_url() -> str:
    url = (os.environ.get("DATABASE_URL") or "").strip()
    if not url:
        data = (os.environ.get("DATA_DIR") or "").strip()
        if data:
            path = Path(data)
            path.mkdir(parents=True, exist_ok=True)
            url = "sqlite:///" + str(path / "tibyan.db")
        else:
            url = "sqlite:///./tibyan.db"
    # Render hands out postgres:// URLs; SQLAlchemy+psycopg3 wants postgresql+psycopg://
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+psycopg://", 1)
    elif url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg://", 1)
    return url


DATABASE_URL = _database_url()
_sqlite = DATABASE_URL.startswith("sqlite")
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False} if _sqlite else {})

from sqlalchemy.orm import sessionmaker  # noqa: E402

SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


def get_db():
    with SessionLocal() as db:
        yield db
