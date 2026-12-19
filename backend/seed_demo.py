"""建立展示用的合成資料（3 個專案、6 個版本、醫師回饋與簽核紀錄；第 7 個 STL 留給現場 Demo 上傳）。

全部資料都是合成的：人名、帳號、STL 幾何都不是真實病患或企業資料。
模型版本透過真正的上傳 API（分塊上傳 → 背景 worker 驗證 → 建立版本）建立，
回饋、版本關聯與簽核也都走正式 API，最後只把時間往前調，讓時間線看起來像實際進行了幾週。

用法（服務啟動後，在 backend 容器內執行）：
    docker compose -f docker-compose.ms3.yml exec backend python seed_demo.py
已存在的同名專案會略過，不會重複建立。
"""
import hashlib
import json
import os
import sys
import time
from contextlib import contextmanager
from datetime import datetime, timedelta
from pathlib import Path

import httpx
from passlib.context import CryptContext

from app.database import SessionLocal
from app.models import Feedback, Material, ModelVersion, Project, User
from app.models.audit_log import AuditLog
from app.models.event import Event
from app.models.model_version import VersionStatus
from app.models.user import UserRole

BASE = os.environ.get('DEMO_API', 'http://127.0.0.1:8000/api/v1')
MODELS = Path(__file__).resolve().parent / 'demo' / 'models'
ANCHORS = json.loads((MODELS / 'anchors.json').read_text(encoding='utf-8'))
# 公開部署時請用環境變數 DEMO_PASSWORD 換掉預設密碼
PASSWORD = os.environ.get('DEMO_PASSWORD', 'Demo-2026!')
NOW = datetime.utcnow()

USERS = {
    'admin': ('陳怡安', 'chen.admin@demo.example', UserRole.admin),
    'lin': ('林志明 醫師', 'dr.lin@demo.example', UserRole.doctor),
    'huang': ('黃雅琪 醫師', 'dr.huang@demo.example', UserRole.doctor),
    'wang': ('王子豪', 'eng.wang@demo.example', UserRole.engineer),
    'li': ('李佩珊', 'eng.li@demo.example', UserRole.engineer),
    'vendor': ('宏達精密加工', 'vendor.hongda@demo.example', UserRole.vendor),
}

MATERIALS = {
    'ti': ('Ti-6Al-4V ELI 醫療級鈦合金', {'density': 4.43, 'unit_price': 450, 'unit_price_unit': 'per_g'}),
    'pa12': ('PA12 醫療級尼龍（3D 列印）', {'density': 1.01, 'unit_price': 35, 'unit_price_unit': 'per_g'}),
}


def ensure_accounts():
    pwd = CryptContext(schemes=['bcrypt'])
    with SessionLocal.begin() as db:
        for name, email, role in USERS.values():
            if not db.query(User).filter_by(email=email).first():
                db.add(User(name=name, email=email, hashed_password=pwd.hash(PASSWORD), role=role))
        for name, params in MATERIALS.values():
            if not db.query(Material).filter_by(name=name).first():
                db.add(Material(name=name, physical_parameters=params))
    with SessionLocal() as db:
        ids = {key: db.query(User).filter_by(email=email).one().user_id for key, (_, email, _) in USERS.items()}
        mats = {key: db.query(Material).filter_by(name=name).one().material_id for key, (name, _) in MATERIALS.items()}
    return ids, mats


class Client:
    def __init__(self):
        self.http = httpx.Client(base_url=BASE, timeout=60)
        self.tokens = {}

    def headers(self, who):
        if who not in self.tokens:
            response = self.http.post('/auth/login', json={'email': USERS[who][1], 'password': PASSWORD})
            response.raise_for_status()
            self.tokens[who] = {'Authorization': 'Bearer ' + response.json()['access_token']}
        return self.tokens[who]

    def call(self, who, method, path, **kwargs):
        response = self.http.request(method, path, headers=self.headers(who), **kwargs)
        if response.status_code >= 400:
            sys.exit(f'{method} {path} 失敗：{response.status_code} {response.text}')
        return response.json() if response.content else None


api = Client()


@contextmanager
def happened(days_ago, hours=10):
    """把這段操作產生的事件時間調到 days_ago 天前（台灣時間約上午／下午）。"""
    with SessionLocal() as db:
        before = db.query(Event.event_id).order_by(Event.event_id.desc()).first()
        last_log = db.query(AuditLog.log_id).order_by(AuditLog.log_id.desc()).first()
    before_id = before[0] if before else 0
    last_log_id = last_log[0] if last_log else 0
    when = (NOW - timedelta(days=days_ago)).replace(hour=hours - 8, minute=(days_ago * 7) % 60, second=0, microsecond=0)
    yield when
    with SessionLocal.begin() as db:
        db.query(Event).filter(Event.event_id > before_id).update({'created_at': when}, synchronize_session=False)
        # 稽核紀錄的時間也要一起調整，才會和版本日期一致。（IP 仍是 127.0.0.1，因為示範資料由伺服器內的腳本建立。）
        db.query(AuditLog).filter(AuditLog.log_id > last_log_id).update({'timestamp': when}, synchronize_session=False)
        # 這段期間新增的回饋，提出時間也跟著事件一起調整。
        new_feedback_ids = [
            row[0] for row in db.query(Event.target_id).filter(
                Event.event_id > before_id,
                Event.event_type == 'comment.created',
                Event.target_type == 'feedback',
            )
        ]
        if new_feedback_ids:
            db.query(Feedback).filter(Feedback.feedback_id.in_(new_feedback_ids)).update(
                {'created_at': when}, synchronize_session=False)


def upload(who, project_id, material_id, filename, description, parent=None):
    data = (MODELS / filename).read_bytes()
    chunk_size = 1024 * 1024
    total = max(1, -(-len(data) // chunk_size))
    form = {'material_id': str(material_id), 'total_chunks': str(total), 'hash_value': hashlib.sha256(data).hexdigest(), 'description': description}
    if parent:
        form['parent_version_id'] = str(parent)
    version_id = api.call(who, 'POST', f'/projects/{project_id}/versions/upload/init', data=form)['version_id']
    for index in range(total):
        part = data[index * chunk_size:(index + 1) * chunk_size]
        api.call(who, 'POST', f'/projects/{project_id}/versions/{version_id}/upload/chunk',
                 data={'chunk_index': str(index), 'chunk_md5': hashlib.md5(part).hexdigest()},
                 files={'chunk': (filename, part, 'model/stl')})
    job = api.call(who, 'POST', f'/projects/{project_id}/versions/{version_id}/upload/complete')['job_id']
    for _ in range(240):
        status = api.call(who, 'GET', f'/projects/{project_id}/versions/{version_id}/upload/status/{job}')['status']
        if status in ('DONE', 'FAILED'):
            break
        time.sleep(0.5)
    if status != 'DONE':
        sys.exit(f'{filename} 處理失敗：{status}')
    print(f'  上傳 {filename} → 版本 {version_id}')
    return version_id


def feedback(who, project_id, version_id, text, anchor=None):
    body = {'content': text}
    if anchor:
        model, point = anchor
        body['coordinates'] = ANCHORS[model][point]
    return api.call(who, 'POST', f'/projects/{project_id}/versions/{version_id}/feedbacks', json=body)['feedback_id']


def link(who, project_id, version_id, feedback_ids):
    for feedback_id in feedback_ids:
        api.call(who, 'POST', f'/projects/{project_id}/versions/{version_id}/references', json={'target_type': 'feedback', 'target_id': feedback_id})


def sign(who, project_id, version_id, reason):
    api.call(who, 'POST', f'/projects/{project_id}/versions/{version_id}/lock', json={'reason': reason, 'password': PASSWORD})


def set_version_time(version_id, when):
    with SessionLocal.begin() as db:
        db.get(ModelVersion, version_id).timestamp = when


def create_project(name, description, product, material, members, days_ago):
    with SessionLocal.begin() as db:
        existing = db.query(Project).filter_by(name=name, is_deleted=False).first()
        if existing:
            statuses = {v.status for v in db.query(ModelVersion).filter_by(project_id=existing.project_id)}
            if statuses and VersionStatus.uploading not in statuses:
                print(f'略過已存在的專案：{name}')
                return None
        if existing:
            # 上次建立到一半就失敗（例如檔案服務還沒啟動），把未完成的專案標成刪除後重建。
            existing.is_deleted = True
            existing.deleted_at = datetime.utcnow()
            print(f'重建未完成的專案：{name}')
    with happened(days_ago, 9) as when:
        project = api.call('admin', 'POST', '/projects/', json={'name': name, 'description': description, 'product_name': product, 'material_name': material})
        for who, level in members:
            api.call('admin', 'POST', f"/projects/{project['project_id']}/members", params={'user_id': USER_IDS[who], 'access_level': level})
    with SessionLocal.begin() as db:
        db.get(Project, project['project_id']).created_at = when
    print(f"建立專案：{name}（#{project['project_id']}）")
    return project['project_id']


def wait_for_services(timeout=180):
    """雲端部署時，網站與檔案服務可能比這支程式晚幾十秒才就緒。"""
    from app.storage import ensure_bucket
    deadline = time.time() + timeout
    while True:
        try:
            httpx.get(BASE.rsplit('/api/', 1)[0] + '/health', timeout=5).raise_for_status()
            ensure_bucket()
            return
        except Exception as exc:
            if time.time() > deadline:
                raise
            print(f'等待服務就緒：{type(exc).__name__}')
            time.sleep(5)


wait_for_services()
USER_IDS, MATERIAL_IDS = ensure_accounts()


def mandible_case():
    pid = create_project(
        '下顎骨重建鈦板｜個案 A12',
        '下顎骨部分切除後重建，依術前 CT 設計客製化鈦板（示範資料）',
        '客製化下顎骨重建鈦板', 'Ti-6Al-4V ELI',
        [('lin', 'read_only'), ('wang', 'edit'), ('vendor', 'read_only')], 22)
    if not pid:
        return
    ti = MATERIAL_IDS['ti']
    with happened(21, 14) as when:
        v1 = upload('wang', pid, ti, 'mandible_plate_v1.stl', '初版：依 CT 重建骨面設計，4 孔固定')
    set_version_time(v1, when)
    with happened(20, 16):
        f1 = feedback('lin', pid, v1, '第 3 孔太靠近下齒槽神經管投影區，建議往近心端移 2–3 mm。', ('mandible_v1', 'hole_near_canal'))
        f2 = feedback('lin', pid, v1, '遠心端邊緣和骨面有間隙，弧度請再貼合一些。', ('mandible_v1', 'edge_gap'))
    with happened(14, 11) as when:
        v2 = upload('wang', pid, ti, 'mandible_plate_v2.stl', '改為 6 孔，弧度依骨面重新擬合', parent=v1)
        link('wang', pid, v2, [f1, f2])
    set_version_time(v2, when)
    with happened(13, 15):
        f3 = feedback('lin', pid, v2, '第 4 孔和骨緣距離偏近（約 2 mm），建議再內移 1 mm；板厚可略增加強度。', ('mandible_v2', 'third_hole'))
    with happened(8, 10) as when:
        v3 = upload('wang', pid, ti, 'mandible_plate_v3.stl', '板厚 2.0 → 2.4 mm，第 4 孔內移 1 mm', parent=v2)
        link('wang', pid, v3, [f3])
    set_version_time(v3, when)
    with happened(7, 17) as when:
        sign('lin', pid, v3, '孔位與弧度符合術前規劃，同意進入製作。')
    with SessionLocal.begin() as db:
        db.get(ModelVersion, v3).signed_off_at = when


def tibial_case():
    pid = create_project(
        '脛骨高位截骨導板｜個案 B07',
        '內側開放式高位脛骨截骨，客製化截骨與導針定位導板（示範資料）',
        '客製化截骨導板', 'PA12 醫療級尼龍',
        [('huang', 'read_only'), ('li', 'edit'), ('lin', 'read_only')], 11)
    if not pid:
        return
    pa = MATERIAL_IDS['pa12']
    with happened(10, 10) as when:
        v1 = upload('li', pid, pa, 'tibial_guide_v1.stl', '初版截骨導板：鋸片槽 12°，雙導針')
    set_version_time(v1, when)
    with happened(9, 14):
        f1 = feedback('huang', pid, v1, '鋸片槽角度 12° 偏大，依術前規劃請改成 8°。', ('guide_v1', 'slot'))
        f2 = feedback('huang', pid, v1, '只有兩支導針不夠穩，建議改成三點固定。', ('guide_v1', 'pin_left'))
    with happened(3, 16) as when:
        v2 = upload('li', pid, pa, 'tibial_guide_v2.stl', '鋸片槽改 8°，增加中央導針孔', parent=v1)
        link('li', pid, v2, [f1, f2])
    set_version_time(v2, when)


def cranial_case():
    pid = create_project(
        '顱骨修補網板｜個案 C03',
        '顱骨缺損修補，客製化鈦網板（示範資料）',
        '客製化顱骨修補網板', 'Ti-6Al-4V ELI',
        [('lin', 'read_only'), ('wang', 'edit')], 3)
    if not pid:
        return
    with happened(2, 11) as when:
        v1 = upload('wang', pid, MATERIAL_IDS['ti'], 'cranial_mesh_v1.stl', '初版網板：直徑 60 mm，無固定耳片')
    set_version_time(v1, when)
    with happened(1, 15):
        feedback('lin', pid, v1, '網板邊緣請加 4 個固定耳片，方便打鈦釘固定。', ('cranial_v1', 'rim'))


mandible_case()
tibial_case()
cranial_case()
print('\n完成。示範帳號密碼皆為 ' + ('環境變數 DEMO_PASSWORD 的值' if os.environ.get('DEMO_PASSWORD') else PASSWORD) + '：')
for name, email, role in USERS.values():
    print(f'  {name:<10} {email}')
print('現場展示可用的新版本檔案：backend/demo/models/cranial_mesh_v2.stl')
