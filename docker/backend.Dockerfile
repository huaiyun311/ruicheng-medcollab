FROM public.ecr.aws/docker/library/node@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS ui
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build
FROM public.ecr.aws/docker/library/python@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app
WORKDIR /app
COPY backend/requirements.txt backend/requirements-lock.txt ./
RUN pip install --no-cache-dir --timeout 120 --retries 10 -r requirements-lock.txt
COPY backend/ ./
COPY tests/ ./delivery_tests/
COPY --from=ui /ui/dist /app/frontend_dist
CMD ["uvicorn", "delivery_app:app", "--host", "0.0.0.0", "--port", "8000"]
