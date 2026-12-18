"""Real HTTP + MySQL + MinIO + Redis/RQ integration; no service mocks."""
import hashlib
import json
import time
import uuid
from urllib.parse import urlsplit
import httpx
import pytest
from app.database import SessionLocal
from app.models import User, Material, UserProjectMapping, ModelVersion
from app.models.user_project_mapping import AccessLevel
from app.storage import minio_client, BUCKET


def tetrahedron():
    faces = [((0,0,0),(0,10,0),(10,0,0)), ((0,0,0),(10,0,0),(0,0,10)),
             ((0,0,0),(0,0,10),(0,10,0)), ((10,0,0),(0,10,0),(0,0,10))]
    lines = ['solid ms3_tetrahedron']
    for face in faces:
        lines += ['facet normal 0 0 0', 'outer loop']
        lines += ['vertex ' + ' '.join(map(str, point)) for point in face]
        lines += ['endloop', 'endfacet']
    return ('\n'.join(lines + ['endsolid ms3_tetrahedron'])+'\n').encode()


@pytest.fixture
def flow():
    with httpx.Client(base_url='http://backend:8000', timeout=30) as c:
        headers = {}
        for role in ('admin', 'doctor', 'vendor', 'engineer'):
            r = c.post('/api/v1/auth/login', json={'email':f'{role}@ms3.example','password':'MS3-demo-only-2026'})
            assert r.status_code == 200, r.text
            headers[role] = {'Authorization':'Bearer '+r.json()['access_token']}
        r = c.post('/api/v1/projects/', headers=headers['admin'], json={'name':'MS3 integration '+uuid.uuid4().hex[:8], 'description':'Synthetic automated test; no patient data'})
        assert r.status_code == 201, r.text
        pid = r.json()['project_id']
        with SessionLocal.begin() as db:
            for role in ('doctor', 'vendor', 'engineer'):
                u = db.query(User).filter_by(email=f'{role}@ms3.example').one()
                db.add(UserProjectMapping(project_id=pid,user_id=u.user_id,access_level=AccessLevel.read_only))
            mid = db.query(Material).filter_by(name='MS3 test titanium').one().material_id
        yield c, headers, pid, mid


def init(flow, total=3, sha=None, parent=None):
    c,h,pid,mid = flow
    data={'material_id':str(mid),'total_chunks':str(total),'hash_value':sha or hashlib.sha256(tetrahedron()).hexdigest(), 'description':'Actual STL chunk upload integration test'}
    if parent is not None:data['parent_version_id']=str(parent)
    r=c.post(f'/api/v1/projects/{pid}/versions/upload/init',headers=h['admin'],data=data)
    assert r.status_code == 201, r.text
    return r.json()['version_id']


def chunk(flow, vid, idx, data, md5=None):
    c,h,pid,_=flow
    form={'chunk_index':str(idx)}
    if md5 is not None:form['chunk_md5']=md5
    return c.post(f'/api/v1/projects/{pid}/versions/{vid}/upload/chunk',headers=h['admin'],data=form,files={'chunk':('tetrahedron.stl',data,'model/stl')})


def upload_all(flow, vid):
    data=tetrahedron(); n=len(data)//3
    # Deliberately out of order: server must assemble by chunk index.
    for idx,part in [(2,data[2*n:]),(0,data[:n]),(1,data[n:2*n])]:
        assert chunk(flow,vid,idx,part,hashlib.md5(part).hexdigest()).status_code==204


def complete(flow, vid, expect='DONE'):
    c,h,pid,_=flow
    base=f'/api/v1/projects/{pid}/versions/{vid}'
    r=c.post(base+'/upload/complete',headers=h['admin'])
    assert r.status_code==200,r.text
    job=r.json()['job_id']
    for _ in range(120):
        state=c.get(base+'/upload/status/'+job,headers=h['admin'])
        assert state.status_code==200,state.text
        if state.json()['status'] in ('DONE','FAILED'):break
        time.sleep(.25)
    assert state.json()['status']==expect,state.text
    return state.json()


def test_TC07_complete_upload_and_download(flow, record_property):
    vid=init(flow);upload_all(flow,vid);status=complete(flow,vid)
    c,h,pid,_=flow;base=f'/api/v1/projects/{pid}/versions/{vid}'
    model=c.get(base,headers=h['admin']).json()
    assert model['status']=='draft'
    # The model column is DECIMAL with three fractional digits.
    assert model['volume']==pytest.approx(1000/6,abs=0.0005)
    with SessionLocal() as db:
        saved=db.get(ModelVersion,vid)
        assert saved.hash_value==hashlib.sha256(tetrahedron()).hexdigest()
        assert float(saved.volume)==pytest.approx(1000/6,abs=0.0005)
        assert saved.file_url.endswith(f'/models/{vid}/model.stl')
    assert list(minio_client.list_objects(BUCKET,prefix=f'tmp/{vid}/'))==[]
    signed=c.get(base+'/file-url',headers=h['doctor']).json()
    assert signed['mode']=='signed'
    u=urlsplit(signed['file_url'])
    downloaded=httpx.get('http://minio:9000'+u.path+'?'+u.query,headers={'Host':u.netloc})
    assert downloaded.status_code==200,downloaded.text
    assert downloaded.content==tetrahedron()
    record_property('actual',json.dumps({'version_id':vid,'status':status['status'],'volume_mm3':model['volume'],'sha256':hashlib.sha256(downloaded.content).hexdigest(),'chunks_removed':True,'signed_download':200}))


def test_TC08_missing_chunk_then_resume(flow, record_property):
    vid=init(flow);data=tetrahedron();n=len(data)//3
    assert chunk(flow,vid,0,data[:n]).status_code==204
    c,h,pid,_=flow
    r=c.post(f'/api/v1/projects/{pid}/versions/{vid}/upload/complete',headers=h['admin'])
    assert r.status_code==400 and 'Chunk count mismatch' in r.text
    assert chunk(flow,vid,1,data[n:2*n]).status_code==204
    assert chunk(flow,vid,2,data[2*n:]).status_code==204
    complete(flow,vid)
    record_property('actual','Missing chunks: 400; resumed remaining chunks: DONE')


def test_TC09_bad_md5_rejected_and_retry(flow, record_property):
    vid=init(flow);part=tetrahedron()[:30]
    assert chunk(flow,vid,0,part,'0'*32).status_code==400
    assert list(minio_client.list_objects(BUCKET,prefix=f'tmp/{vid}/'))==[]
    upload_all(flow,vid);complete(flow,vid)
    record_property('actual','Wrong MD5: 400/no object; corrected chunks: DONE')


def test_TC10_bad_sha256_fails_without_final_file(flow, record_property):
    vid=init(flow,sha='0'*64);upload_all(flow,vid);state=complete(flow,vid,'FAILED')
    with SessionLocal() as db:
        v=db.get(ModelVersion,vid)
        assert v.status.value=='uploading' and not v.file_url and v.volume is None
    assert list(minio_client.list_objects(BUCKET,prefix=f'models/{vid}/'))==[]
    assert 'Hash mismatch' in state['message']
    record_property('actual','Worker FAILED/Hash mismatch; MySQL not marked draft; no final object')


def test_TC11_upload_feedback_signoff_traceability(flow, record_property):
    old=init(flow);upload_all(flow,old);complete(flow,old)
    new=init(flow,parent=old);upload_all(flow,new);complete(flow,new)
    c,h,pid,_=flow;base=f'/api/v1/projects/{pid}/versions/{new}'
    body={'content':'MS3 actual upload review','coordinates':{'x':1,'y':2,'z':3}}
    r=c.post(base+'/feedbacks',headers=h['doctor'],json=body)
    assert r.status_code==201,r.text
    assert c.get(base+'/feedbacks',headers=h['doctor']).json()[0]['coordinates']==body['coordinates']
    assert c.get(f'/api/v1/projects/{pid}/versions/{old}/feedbacks',headers=h['doctor']).json()==[]
    assert c.post(base+'/lock',headers=h['doctor'],json={'reason':'MS3 synthetic verification','password':'wrong'}).status_code==401
    r=c.post(base+'/lock',headers=h['doctor'],json={'reason':'MS3 synthetic verification','password':'MS3-demo-only-2026'})
    assert r.status_code==200,r.text
    assert c.get(base,headers=h['doctor']).json()['status']=='locked'
    assert c.post(base+'/lock',headers=h['doctor'],json={'reason':'retry','password':'MS3-demo-only-2026'}).status_code==400
    trace=c.get(base+'/traceability',headers=h['doctor'])
    assert trace.status_code==200,trace.text
    assert any(str(old) in str(n['id']) and n['data']['kind']=='model_version' for n in trace.json()['nodes']),trace.text
    record_property('actual',f'Actual upload v{old}->v{new}; feedback 201/version isolation; lock 401->200->400; traceability 200')


def test_TC12_real_stack_role_and_project_isolation(flow, record_property):
    vid=init(flow);upload_all(flow,vid);complete(flow,vid)
    c,h,pid,_=flow;base=f'/api/v1/projects/{pid}/versions/{vid}'
    body={'content':'role probe','coordinates':{'x':1,'y':2,'z':3}}
    for role in ('vendor','engineer'):
        assert c.post(base+'/feedbacks',headers=h[role],json=body).status_code==403
        assert c.get(base+'/feedbacks',headers=h[role]).status_code==200
    with SessionLocal.begin() as db:
        uid=db.query(User).filter_by(email='vendor@ms3.example').one().user_id
        db.query(UserProjectMapping).filter_by(project_id=pid,user_id=uid).delete()
    assert c.get(base,headers=h['vendor']).status_code==403
    assert c.post(base+'/feedbacks',headers=h['admin'],json=body).status_code==201
    record_property('actual','MySQL/HTTP: vendor & engineer POST403/GET200; removed member GET403; admin POST201')


def test_TC13_upload_input_bounds(flow, record_property):
    c,h,pid,mid=flow
    url=f'/api/v1/projects/{pid}/versions/upload/init'
    base={'material_id':str(mid),'hash_value':hashlib.sha256(tetrahedron()).hexdigest()}
    assert c.post(url,headers=h['admin'],data={**base,'total_chunks':'0'}).status_code==422
    assert c.post(url,headers=h['admin'],data={**base,'total_chunks':'1','hash_value':'invalid'}).status_code==422
    vid=init(flow)
    assert chunk(flow,vid,-1,b'bad').status_code==422
    assert chunk(flow,vid,3,b'bad').status_code==400
    assert list(minio_client.list_objects(BUCKET,prefix=f'tmp/{vid}/'))==[]
    record_property('actual','Zero chunks/bad SHA/negative index: 422; index beyond total: 400; no objects')


def test_TC14_upload_job_bound_to_version(flow, record_property):
    a=init(flow);upload_all(flow,a)
    c,h,pid,_=flow
    r=c.post(f'/api/v1/projects/{pid}/versions/{a}/upload/complete',headers=h['admin'])
    assert r.status_code==200
    job=r.json()['job_id']
    b=init(flow)
    assert c.get(f'/api/v1/projects/{pid}/versions/{b}/upload/status/{job}',headers=h['admin']).status_code==404
    record_property('actual','Job from another version: 404')



def open_mesh():
    """少一個面的四面體：網格不封閉，體積不可靠。"""
    text = tetrahedron().decode()
    cut = text.rfind('facet normal')
    return (text[:cut] + 'endsolid ms3_open\n').encode()


def test_TC21_mesh_closed_flag(flow, record_property):
    """TC21：封閉網格標為 mesh_closed=True，缺面的網格標為 False，讓畫面提示體積僅供參考。"""
    c, h, pid, _ = flow
    results = {}
    for name, data in (('closed', tetrahedron()), ('open', open_mesh())):
        vid = init(flow, total=1, sha=hashlib.sha256(data).hexdigest())
        assert chunk(flow, vid, 0, data, hashlib.md5(data).hexdigest()).status_code == 204
        complete(flow, vid)
        results[name] = c.get(f'/api/v1/projects/{pid}/versions/{vid}', headers=h['admin']).json()['mesh_closed']
    record_property('actual', str(results))
    assert results == {'closed': True, 'open': False}


def test_TC26_same_origin_file_link(flow, record_property):
    """TC26：雲端部署用的同網址檔案連結，內容與原檔相同；簽章被竄改時拒絕（403）。"""
    vid = init(flow); upload_all(flow, vid); complete(flow, vid)
    c, h, pid, _ = flow
    link = c.get(f'/api/v1/projects/{pid}/versions/{vid}/file-url', headers=h['admin']).json()['proxy_url']
    assert link.startswith('/api/v1/files?')
    ok = c.get(link)
    tampered = c.get(link[:-4] + ('0000' if not link.endswith('0000') else '1111'))
    record_property('actual', f'ok={ok.status_code}; tampered={tampered.status_code}')
    assert ok.status_code == 200
    assert hashlib.sha256(ok.content).hexdigest() == hashlib.sha256(tetrahedron()).hexdigest()
    assert tampered.status_code == 403
