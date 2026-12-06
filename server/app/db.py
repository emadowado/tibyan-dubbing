import os

from sqlalchemy import create_engine

DATABASE_URL = os.environ.get("DATABASE_URL") or "sqlite:///./tibyan.db"
# Render hands out postgres:// URLs; SQLAlchemy+psycopg3 wants postgresql+psycopg://
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql+psycopg://", 1)
elif DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg://", 1)

engine = create_engine(DATABASE_URL)

from sqlalchemy.orm import sessionmaker  # noqa: E402

SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


def get_db():
    with SessionLocal() as db:
        yield db
