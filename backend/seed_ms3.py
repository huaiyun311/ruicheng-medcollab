"""Seed synthetic test identities, never model versions or upload results."""
import os
from passlib.context import CryptContext
from app.database import SessionLocal
from app.models import User, Material
from app.models.user import UserRole

pwd = CryptContext(schemes=['bcrypt'])
with SessionLocal.begin() as db:
    for role in ('admin', 'doctor', 'engineer', 'vendor'):
        email = f'{role}@ms3.example'
        if not db.query(User).filter_by(email=email).first():
            db.add(User(name=f'MS3 {role}', email=email,
                        hashed_password=pwd.hash(os.environ.get('MS3_DEMO_PASSWORD', 'MS3-demo-only-2026')), role=UserRole(role)))
    if not db.query(Material).filter_by(name='MS3 test titanium').first():
        db.add(Material(name='MS3 test titanium', physical_parameters={
            'density': 4.43, 'unit_price': 450, 'unit_price_unit': 'per_g'}))
print('Synthetic accounts and material ready; no versions preloaded.')
