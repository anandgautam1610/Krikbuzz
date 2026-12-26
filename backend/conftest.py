import pytest


@pytest.fixture(scope="module")
def anyio_backend() -> str:
    """Restrict anyio async tests to the asyncio backend."""
    return "asyncio"
