"""Serve the integrated React build and original API from one origin."""
from pathlib import Path
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from app.main import app

DIST = Path(__file__).resolve().parent / 'frontend_dist'
for directory in ('assets', 'demo', 'images'):
    if (DIST / directory).exists():
        app.mount('/' + directory, StaticFiles(directory=DIST / directory), name=directory)

@app.get('/{path:path}', include_in_schema=False)
def frontend(path: str):
    if path.startswith('api/'):
        from fastapi import HTTPException
        raise HTTPException(404, 'API route not found')
    return FileResponse(DIST / 'index.html')
