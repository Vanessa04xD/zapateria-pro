# Horma — servidor del estudio de fotos (Cloud Run)
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 OMP_NUM_THREADS=2
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# ISNet general-use (DIS, Apache 2.0), versión ONNX publicada por rembg
ADD https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx /app/models/isnet-general-use.onnx

COPY studio.py main.py ./

# Cloud Run define $PORT
CMD exec uvicorn main:app --host 0.0.0.0 --port ${PORT:-8080} --workers 1
