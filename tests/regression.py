"""MS3 supplementary regression tests against the course backend plus TC06 fix."""
import sys
from pathlib import Path
import pytest

ROOT = Path(__file__).resolve().parent.parent
BACKEND = ROOT / 'backend' if (ROOT / 'backend').exists() else ROOT
sys.path.insert(0, str(BACKEND))
sys.path.insert(0, str(BACKEND / 'tests'))
from test_feedback_review import review_session


def test_ms3_uninvited_project_is_denied(review_session, record_property):
    client, _, v2, doctor_id = review_session
    from app.database import get_db
    from app.main import app
    from app.models.user_project_mapping import UserProjectMapping
    project_id = int(v2.split('/projects/')[1].split('/')[0])
    dbgen = app.dependency_overrides[get_db]()
    db = next(dbgen)
    try:
        db.query(UserProjectMapping).filter_by(project_id=project_id, user_id=doctor_id).delete()
        db.commit()
    finally:
        dbgen.close()
    response = client.get(f'/api/v1/projects/{project_id}/versions')
    record_property('actual', str(response.status_code) + ' ' + response.text)
    assert response.status_code == 403


def test_ms3_signoff_wrong_password_then_success(review_session, record_property):
    client, _, v2, doctor_id = review_session
    version = v2.removesuffix('/feedbacks')
    response = client.post(version + '/lock', json={'reason': 'MS3 示範簽核', 'password': 'wrong-password'})
    assert response.status_code == 401, response.text
    assert client.get(version).json()['status'] == 'draft'
    signed = client.post(version + '/lock', json={'reason': 'MS3 示範簽核', 'password': 'qa-local-password'})
    assert signed.status_code == 200, signed.text
    reloaded = client.get(version).json()
    record_property('actual', str(response.status_code) + ' then ' + str(signed.status_code) + '; locked=' + str(reloaded['status']) + '; signoff saved')
    assert reloaded['status'] == 'locked'
    assert reloaded['signed_off_by'] == doctor_id
    assert reloaded['signoff_reason'] == 'MS3 示範簽核'
    assert reloaded['signed_off_at']
    assert reloaded['signoff_user_snapshot']['role'] == 'doctor'


def test_ms3_duplicate_signoff_is_denied(review_session, record_property):
    client, _, v2, _ = review_session
    path = v2.removesuffix('/feedbacks') + '/lock'
    body = {'reason': 'MS3 示範簽核', 'password': 'qa-local-password'}
    first = client.post(path, json=body)
    second = client.post(path, json=body)
    record_property('actual', str(first.status_code) + ' then ' + str(second.status_code) + ' ' + second.text)
    assert first.status_code == 200
    assert second.status_code == 400


def test_ms3_readonly_vendor_cannot_create_feedback(review_session, record_property):
    client, _, v2, doctor_id = review_session
    from app.database import get_db
    from app.main import app
    from app.models.user import User, UserRole
    dbgen = app.dependency_overrides[get_db]()
    db = next(dbgen)
    try:
        user = db.get(User, doctor_id)
        user.role = UserRole.vendor
        db.commit()
    finally:
        dbgen.close()
    response = client.post(v2, json={'content': 'MS3 vendor permission probe', 'coordinates': {'x': 1, 'y': 2, 'z': 3}})
    reloaded = client.get(v2)
    assert reloaded.status_code == 200, reloaded.text
    saved = reloaded.json()
    record_property('actual', str(response.status_code) + '; GET=' + str(reloaded.status_code) + '; saved feedback count=' + str(len(saved)))
    assert response.status_code == 403, 'Expected 403 for read-only vendor, got ' + str(response.status_code) + '; row was saved=' + str(len(saved))
    assert saved == []


@pytest.mark.parametrize('role,expected', [('admin', 201), ('engineer', 403)])
def test_ms3_feedback_role_regression(review_session, record_property, role, expected):
    client, _, v2, user_id = review_session
    from app.database import get_db
    from app.main import app
    from app.models.user import User, UserRole
    dbgen = app.dependency_overrides[get_db]()
    db = next(dbgen)
    try:
        db.get(User, user_id).role = UserRole(role)
        db.commit()
    finally:
        dbgen.close()
    response = client.post(v2, json={'content': 'MS3 role regression', 'coordinates': {'x': 1, 'y': 2, 'z': 3}})
    saved = client.get(v2)
    assert saved.status_code == 200
    record_property('actual', role + ': POST=' + str(response.status_code) + '; rows=' + str(len(saved.json())))
    assert response.status_code == expected, response.text
    assert len(saved.json()) == (1 if expected == 201 else 0)


def test_ms3_locked_version_feedback_is_read_only(review_session, record_property):
    """TC18：版本簽核鎖定後，回饋作者也不能修改或刪除該版回饋。"""
    client, _, v2, _ = review_session
    created = client.post(v2, json={'content': '鎖版前的回饋', 'coordinates': {'x': 1, 'y': 2, 'z': 3}})
    assert created.status_code == 201, created.text
    feedback_id = created.json()['feedback_id']
    assert created.json()['author_name'] == 'QA Reviewer'
    signed = client.post(v2.removesuffix('/feedbacks') + '/lock', json={'reason': '鎖版測試', 'password': 'qa-local-password'})
    assert signed.status_code == 200, signed.text
    edited = client.put(f'{v2}/{feedback_id}', json={'content': '鎖版後偷改'})
    deleted = client.delete(f'{v2}/{feedback_id}')
    rows = client.get(v2).json()
    record_property('actual', f'PUT={edited.status_code}; DELETE={deleted.status_code}; content={rows[0]["content"]}')
    assert edited.status_code == 409, edited.text
    assert deleted.status_code == 409, deleted.text
    assert rows[0]['content'] == '鎖版前的回饋'


def test_ms3_linking_feedback_marks_it_addressed(review_session, record_property):
    """新版連結舊版回饋後，回饋狀態變成已處理，追溯圖可看到關聯。"""
    client, v1, v2, doctor_id = review_session
    from app.database import get_db
    from app.main import app
    from app.models.user_project_mapping import AccessLevel, UserProjectMapping
    created = client.post(v1, json={'content': 'v1 孔位太靠近邊緣', 'coordinates': {'x': 4, 'y': 5, 'z': 6}})
    feedback_id = created.json()['feedback_id']
    dbgen = app.dependency_overrides[get_db]()
    db = next(dbgen)
    try:
        db.query(UserProjectMapping).filter_by(user_id=doctor_id).update({'access_level': AccessLevel.edit})
        db.commit()
    finally:
        dbgen.close()
    version2 = v2.removesuffix('/feedbacks')
    linked = client.post(version2 + '/references', json={'target_type': 'feedback', 'target_id': feedback_id})
    assert linked.status_code == 201, linked.text
    status = client.get(v1).json()[0]['status']
    trace = client.get(version2 + '/traceability').json()
    record_property('actual', f'link={linked.status_code}; status={status}; nodes={[n["id"] for n in trace["nodes"]]}')
    assert status == 'converted'
    assert f'feedback-{feedback_id}' in [node['id'] for node in trace['nodes']]


def test_ms3_vendor_cannot_create_project(review_session, record_property):
    client, _, _, doctor_id = review_session
    from app.database import get_db
    from app.main import app
    from app.models.user import User, UserRole
    dbgen = app.dependency_overrides[get_db]()
    db = next(dbgen)
    try:
        db.get(User, doctor_id).role = UserRole.vendor
        db.commit()
    finally:
        dbgen.close()
    response = client.post('/api/v1/projects/', json={'name': 'vendor probe'})
    record_property('actual', str(response.status_code))
    assert response.status_code == 403, response.text


# ---- 期末收尾（老師 MS3 回饋：鎖版後回饋不可再變動、版本與回饋關聯要穩定）----

def _grant_edit(doctor_id):
    from app.database import get_db
    from app.main import app
    from app.models.user_project_mapping import AccessLevel, UserProjectMapping
    dbgen = app.dependency_overrides[get_db]()
    db = next(dbgen)
    try:
        db.query(UserProjectMapping).filter_by(user_id=doctor_id).update({'access_level': AccessLevel.edit})
        db.commit()
    finally:
        dbgen.close()


def test_final_locked_version_rejects_new_feedback(review_session, record_property):
    """TC19：版本鎖定後，連新增回饋也會被拒絕（409），回饋數量不變。"""
    client, _, v2, _ = review_session
    signed = client.post(v2.removesuffix('/feedbacks') + '/lock', json={'reason': '鎖版測試', 'password': 'qa-local-password'})
    assert signed.status_code == 200, signed.text
    created = client.post(v2, json={'content': '鎖版後新增', 'coordinates': {'x': 1, 'y': 1, 'z': 1}})
    record_property('actual', f'POST={created.status_code}')
    assert created.status_code == 409, created.text
    assert client.get(v2).json() == []


def test_final_locked_version_rejects_new_reference(review_session, record_property):
    """TC20：已簽核的版本不能事後補上回應關聯。"""
    client, v1, v2, doctor_id = review_session
    _grant_edit(doctor_id)
    feedback_id = client.post(v1, json={'content': 'v1 意見', 'coordinates': {'x': 0, 'y': 0, 'z': 0}}).json()['feedback_id']
    version2 = v2.removesuffix('/feedbacks')
    assert client.post(version2 + '/lock', json={'reason': '鎖版', 'password': 'qa-local-password'}).status_code == 200
    linked = client.post(version2 + '/references', json={'target_type': 'feedback', 'target_id': feedback_id})
    record_property('actual', f'link={linked.status_code}; status={client.get(v1).json()[0]["status"]}')
    assert linked.status_code == 409, linked.text
    assert client.get(v1).json()[0]['status'] != 'converted'


def test_final_reference_rules(review_session, record_property):
    """TC21：只能回應較舊版本的回饋，且同一則回饋不能重複關聯。"""
    client, v1, v2, doctor_id = review_session
    _grant_edit(doctor_id)
    on_v2 = client.post(v2, json={'content': 'v2 意見', 'coordinates': {'x': 0, 'y': 0, 'z': 0}}).json()['feedback_id']
    on_v1 = client.post(v1, json={'content': 'v1 意見', 'coordinates': {'x': 0, 'y': 0, 'z': 0}}).json()['feedback_id']
    version1, version2 = v1.removesuffix('/feedbacks'), v2.removesuffix('/feedbacks')
    backwards = client.post(version1 + '/references', json={'target_type': 'feedback', 'target_id': on_v2})
    same = client.post(version2 + '/references', json={'target_type': 'feedback', 'target_id': on_v2})
    first = client.post(version2 + '/references', json={'target_type': 'feedback', 'target_id': on_v1})
    again = client.post(version2 + '/references', json={'target_type': 'feedback', 'target_id': on_v1})
    record_property('actual', f'backwards={backwards.status_code}; same={same.status_code}; first={first.status_code}; again={again.status_code}')
    assert backwards.status_code == 422
    assert same.status_code == 422
    assert first.status_code == 201
    assert again.status_code == 409


def test_final_api_times_are_utc(review_session, record_property):
    """TC22：API 回傳的時間都帶 UTC 標記（Z），前端才能正確換成台灣時間。"""
    client, _, v2, _ = review_session
    version = client.get(v2.removesuffix('/feedbacks')).json()
    record_property('actual', version['timestamp'])
    assert version['timestamp'].endswith('Z')
