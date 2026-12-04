$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
docker compose -f docker-compose.ms3.yml exec -T backend python -m pytest delivery_tests/test_upload_chain.py delivery_tests/regression.py tests/test_feedback_review.py -v -o junit_family=legacy --junitxml=/app/final-results.xml
if ($LASTEXITCODE -ne 0) { throw 'Regression or integration tests failed' }
docker compose -f docker-compose.ms3.yml cp backend:/app/final-results.xml ./final-results.xml
if ($LASTEXITCODE -ne 0) { throw 'Failed to copy test evidence' }
