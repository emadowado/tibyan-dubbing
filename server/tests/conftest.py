import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import get_db
from app.main import app
from app.models import Base
from app.seed import seed


@pytest.fixture(scope="session")
def Session(tmp_path_factory):
    engine = create_engine(f"sqlite:///{tmp_path_factory.mktemp('db') / 'test.db'}")
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    with Session() as db:
        seed(db)

    def override():
        with Session() as db:
            yield db

    app.dependency_overrides[get_db] = override
    yield Session
    app.dependency_overrides.clear()


@pytest.fixture(scope="session")
def client(Session):
    return TestClient(app)
