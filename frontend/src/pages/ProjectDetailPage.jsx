import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import AuditPanel from '../components/AuditPanel'
import BOMPanel from '../components/BOMPanel'
import CostsPanel from '../components/CostsPanel'
import FeedbackPanel from '../components/FeedbackPanel'
import ProjectMembersPanel from '../components/ProjectMembersPanel'
import ReportsPanel from '../components/ReportsPanel'
import api from '../api/client'
import useAuthStore from '../store/authStore'
import useViewerStore from '../store/viewerStore'
import { errorText } from '../utils/errors'
import { eventLabel, formatDateTime, itemStatusLabel, sourceLabel, VERSION_STATUS_LABELS, ROLE_LABELS } from '../utils/format'
import '../styles/projectDetail.css'

const ModelViewer = lazy(() => import('../components/viewer/ModelViewer'))

const STATUS_COLOR = { draft: '#b45309', locked: '#15803d', uploading: '#2563eb', superseded: '#64748b' }
const STATUS_LABELS = VERSION_STATUS_LABELS
const TAB_LABELS = {
  Status: '狀態',
  Files: '檔案',
  Comments: '留言與標註',
  Traceability: '溯源圖',
  Timeline: '時間線',
  Advanced: '進階',
  Members: '成員',
}
const REPORT_TYPE_LABELS = {
  material_test: '材料測試',
  inspection: '檢驗報告',
  regulatory: '法規文件',
  manufacturing: '製造文件',
  compliance: '合規文件',
  sterilization: '滅菌文件',
}
const REQUIRED_REPORTS = ['material_test', 'inspection', 'compliance']
const SOURCE_LABELS = {
  self_made: '自製',
  purchased: '外購',
  outsourced: '委外',
  customer_supplied: '客供',
}
const CHUNK_SIZE = 5 * 1024 * 1024
const UPLOAD_STATUS_TEXT = { QUEUED: '排隊等待處理', PROCESSING: '正在合併分塊、驗證雜湊並計算體積', DONE: '處理完成', FAILED: '處理失敗' }

function resolveModelUrl(fileUrl) {
  if (!fileUrl || fileUrl === 'placeholder') return null
  if (fileUrl.startsWith('http://example.test')) return null
  return fileUrl
}

async function sha256Hex(file) {
  const buffer = await file.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const formatDate = (value) => formatDateTime(value)

function displayStatus(version, versions) {
  const latest = Math.max(0, ...versions.map((item) => item.version_number))
  if (version.status === 'draft' && version.version_number < latest) return 'superseded'
  return version.status
}

function statusText(version, versions) {
  const status = displayStatus(version, versions)
  if (status === 'superseded') return '已被新版取代'
  return STATUS_LABELS[status] || status
}

function Stat({ label, value, tone = '#bfdbfe', note }) {
  return (
    <div style={{ background: '#fff', border: '1px solid #dbe3ef', borderRadius: 8, padding: 14, boxShadow: '0 2px 8px rgba(23, 32, 51, 0.05)' }}>
      <div style={{ color: '#66758f', fontSize: 12, marginBottom: 7, fontWeight: 800 }}>{label}</div>
      <div style={{ color: tone, fontSize: 24, fontWeight: 900 }}>{value}</div>
      {note && <div style={{ color: '#7b889b', fontSize: 11, marginTop: 6 }}>{note}</div>}
    </div>
  )
}

export default function ProjectDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { logout, user } = useAuthStore()
  const [tab, setTab] = useState('Status')
  const [project, setProject] = useState(null)
  const [versions, setVersions] = useState([])
  const [materials, setMaterials] = useState([])
  const [reports, setReports] = useState([])
  const [feedbacks, setFeedbacks] = useState([])
  const [workspaceFiles, setWorkspaceFiles] = useState([])
  const [workspaceComments, setWorkspaceComments] = useState([])
  const [events, setEvents] = useState([])
  const [projectProduct, setProjectProduct] = useState(null)
  const [activeVersion, setActiveVersion] = useState(null)
  const [locking, setLocking] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadMessage, setUploadMessage] = useState('')
  const [bomNonce, setBomNonce] = useState(0)
  const [feedbackNonce, setFeedbackNonce] = useState(0)
  const [uploadForm, setUploadForm] = useState({ material_id: '', parent_version_id: '', description: '', file: null, addressed: [] })
  const [signoffForm, setSignoffForm] = useState({ reason: '', password: '' })
  const [statusBanner, setStatusBanner] = useState(null)
  const bannerTimer = useRef(null)

  const accessLevel = project?.current_access_level || (user?.role === 'admin' ? 'admin' : 'read_only')
  const canEditProject = user?.role === 'admin' || accessLevel === 'edit' || accessLevel === 'admin'
  const canAdminProject = user?.role === 'admin' || accessLevel === 'admin'
  const canSignOff = user?.role === 'doctor' || user?.role === 'admin'
  const canWriteFeedback = user?.role === 'doctor' || user?.role === 'admin'
  const canUploadReports = canEditProject || user?.role === 'doctor' || user?.role === 'vendor'
  const tabs = useMemo(() => {
    const items = ['Status', 'Files', 'Comments', 'Traceability', 'Timeline', 'Advanced']
    if (canAdminProject) items.push('Members')
    return items
  }, [canAdminProject])
  const selectedTab = tabs.includes(tab) ? tab : tabs[0] || 'Status'

  const refreshVersions = useCallback(async () => {
    const { data } = await api.get(`/projects/${id}/versions`)
    setVersions(data)
    setActiveVersion((current) => {
      if (current) return data.find((version) => version.version_id === current.version_id) || data[data.length - 1] || null
      return data[data.length - 1] || null
    })
    return data
  }, [id])

  const refreshWorkspace = useCallback(async () => {
    const [projectResponse, versionsResponse, materialsResponse, reportsResponse, filesResponse, commentsResponse, eventsResponse, productsResponse] = await Promise.all([
      api.get(`/projects/${id}`).catch(() => ({ data: null })),
      api.get(`/projects/${id}/versions`).catch(() => ({ data: [] })),
      api.get('/materials/').catch(() => ({ data: [] })),
      api.get(`/projects/${id}/reports`).catch(() => ({ data: [] })),
      api.get(`/projects/${id}/files`).catch(() => ({ data: [] })),
      api.get(`/projects/${id}/comments`).catch(() => ({ data: [] })),
      api.get(`/projects/${id}/events`).catch(() => ({ data: [] })),
      api.get('/products').catch(() => ({ data: [] })),
    ])
    const versionRows = versionsResponse.data
    const projectRow = projectResponse.data
    setProject(projectRow)
    setVersions(versionRows)
    // 預設以最新版本當父版本、沿用它的材料，工程師上傳新版時少選兩次。
    const latestRow = versionRows[versionRows.length - 1]
    if (latestRow) {
      setUploadForm((form) => (form.parent_version_id || form.material_id ? form : {
        ...form,
        parent_version_id: String(latestRow.version_id),
        material_id: String(latestRow.material_id || ''),
      }))
    }
    setMaterials(materialsResponse.data)
    setReports(reportsResponse.data)
    setWorkspaceFiles(filesResponse.data)
    setWorkspaceComments(commentsResponse.data)
    setEvents(eventsResponse.data)
    setProjectProduct(productsResponse.data.find((product) => product.product_id === projectRow?.product_id) || null)
    setActiveVersion((current) => {
      if (current) return versionRows.find((version) => version.version_id === current.version_id) || versionRows[versionRows.length - 1] || null
      return versionRows[versionRows.length - 1] || null
    })
    const feedbackRows = await Promise.all(
      versionRows.map((version) => (
        api.get(`/projects/${id}/versions/${version.version_id}/feedbacks`)
          .then((response) => response.data.map((feedback) => ({ ...feedback, version_number: version.version_number })))
          .catch(() => [])
      )),
    )
    setFeedbacks(feedbackRows.flat())
  }, [id])

  useEffect(() => {
    Promise.resolve().then(() => refreshWorkspace())
  }, [refreshWorkspace])

  const parentFeedbacks = useMemo(() => (
    uploadForm.parent_version_id
      ? feedbacks.filter((feedback) => String(feedback.target_version_id) === String(uploadForm.parent_version_id))
      : []
  ), [feedbacks, uploadForm.parent_version_id])
  const isLocked = activeVersion?.status === 'locked'
  const isSuperseded = Boolean(activeVersion) && displayStatus(activeVersion, versions) === 'superseded'

  const canUpload = useMemo(() => uploadForm.material_id && uploadForm.file && !uploading, [uploadForm, uploading])
  const latestNumber = Math.max(0, ...versions.map((version) => version.version_number))
  // 已經有新版本的草稿不再需要簽核，視為「已被新版取代」。
  const draftVersions = versions.filter((version) => version.status === 'draft' && version.version_number === latestNumber)
  const pendingFeedbacks = feedbacks.filter((feedback) => feedback.status === 'submitted')
  const missingReports = REQUIRED_REPORTS.filter((type) => !reports.some((report) => report.report_type === type))
  const uploadDisabledReason = useMemo(() => {
    if (uploading) return '上傳處理中'
    if (!uploadForm.material_id) return '請先選擇材料'
    if (!uploadForm.file) return '請選擇 STL 檔案'
    return '已具備上傳條件'
  }, [uploadForm.file, uploadForm.material_id, uploading])

  const recentActivities = useMemo(() => {
    const versionItems = versions.slice(-3).map((version) => ({
      key: `version-${version.version_id}`,
      title: `v${version.version_number} ${STATUS_LABELS[version.status] || version.status}`,
      detail: version.description || '尚無版本說明',
      time: version.timestamp,
    }))
    const reportItems = reports.slice(0, 3).map((report) => ({
      key: `report-${report.report_id}`,
      title: `報告：${report.name}`,
      detail: REPORT_TYPE_LABELS[report.report_type] || report.report_type,
      time: report.created_at,
    }))
    const feedbackItems = feedbacks.slice(-3).map((feedback) => ({
      key: `feedback-${feedback.feedback_id}`,
      title: `v${feedback.version_number} 回饋`,
      detail: feedback.content,
      time: feedback.resolved_at,
    }))
    const eventItems = events.slice(0, 4).map((event) => ({
      key: `event-${event.event_id}`,
      title: event.summary,
      detail: eventLabel(event.event_type),
      time: event.created_at,
    }))
    return [...eventItems, ...versionItems, ...reportItems, ...feedbackItems].slice(0, 6)
  }, [events, feedbacks, reports, versions])

  const showStatus = useCallback((message, type = 'info') => {
    setStatusBanner({ message, type })
    window.clearTimeout(bannerTimer.current)
    bannerTimer.current = window.setTimeout(() => setStatusBanner(null), 4200)
  }, [])

  const uploadVersion = async (event) => {
    event.preventDefault()
    if (!canUpload) {
      showStatus(uploadDisabledReason, 'error')
      return
    }

    setUploading(true)
    setUploadProgress(0)
    setUploadMessage('正在計算 STL 雜湊')
    try {
      const file = uploadForm.file
      const totalChunks = Math.ceil(file.size / CHUNK_SIZE)
      const hashValue = await sha256Hex(file)

      const initForm = new FormData()
      initForm.append('material_id', uploadForm.material_id)
      initForm.append('total_chunks', String(totalChunks))
      initForm.append('hash_value', hashValue)
      if (uploadForm.description) initForm.append('description', uploadForm.description)
      if (uploadForm.parent_version_id) initForm.append('parent_version_id', uploadForm.parent_version_id)

      setUploadMessage('正在建立上傳工作')
      const { data: init } = await api.post(`/projects/${id}/versions/upload/init`, initForm)

      for (let index = 0; index < totalChunks; index += 1) {
        const chunk = file.slice(index * CHUNK_SIZE, Math.min(file.size, (index + 1) * CHUNK_SIZE))
        const chunkForm = new FormData()
        chunkForm.append('chunk_index', String(index))
        chunkForm.append('chunk', chunk, file.name)
        await api.post(`/projects/${id}/versions/${init.version_id}/upload/chunk`, chunkForm)
        setUploadMessage(`已上傳分塊 ${index + 1} / ${totalChunks}`)
        setUploadProgress(Math.round(((index + 1) / totalChunks) * 70))
      }

      const { data: completed } = await api.post(`/projects/${id}/versions/${init.version_id}/upload/complete`)
      setUploadProgress(75)
      setUploadMessage('背景處理已排程')

      const addressed = [...uploadForm.addressed]
      const poll = window.setInterval(async () => {
        let status
        try {
          ({ data: status } = await api.get(`/projects/${id}/versions/${init.version_id}/upload/status/${completed.job_id}`))
        } catch {
          return
        }
        setUploadProgress(status.progress)
        setUploadMessage(UPLOAD_STATUS_TEXT[status.status] || status.message || status.status)
        if (status.status === 'DONE' || status.status === 'FAILED') {
          window.clearInterval(poll)
          let linked = 0
          let linkFailed = 0
          if (status.status === 'DONE') {
            for (const feedbackId of addressed) {
              await api.post(`/projects/${id}/versions/${init.version_id}/references`, { target_type: 'feedback', target_id: feedbackId })
                .then(() => { linked += 1 })
                .catch(() => { linkFailed += 1 })
            }
          }
          setUploading(false)
          setUploadForm({ material_id: '', parent_version_id: '', description: '', file: null, addressed: [] })
          const freshVersions = await refreshVersions()
          await refreshWorkspace()
          // 上傳成功就直接切到新版本，醫師與工程師看到的就是剛上傳的檔案。
          const uploaded = freshVersions.find((version) => version.version_id === init.version_id)
          if (status.status === 'DONE' && uploaded) setActiveVersion(uploaded)
          if (status.status === 'FAILED') showStatus('模型處理失敗：檔案雜湊不符或格式錯誤，請重新上傳。', 'error')
          if (status.status === 'DONE' && linkFailed) showStatus(`上傳完成，但有 ${linkFailed} 則回饋沒有成功關聯，請到溯源圖確認後重新勾選。`, 'error')
          else if (status.status === 'DONE') showStatus(linked ? `上傳完成，已標記 ${linked} 則回饋在新版處理。` : '上傳完成，版本清單已更新。', 'success')
        }
      }, 1200)
    } catch (error) {
      setUploading(false)
      setUploadMessage('')
      showStatus(errorText(error, '上傳失敗，請稍後再試。'), 'error')
    }
  }

  const lockVersion = async () => {
    if (!activeVersion || activeVersion.status === 'locked') return
    if (!signoffForm.reason.trim() || !signoffForm.password) {
      showStatus('請填寫簽核理由並輸入確認密碼', 'error')
      return
    }
    setLocking(true)
    try {
      const { data } = await api.post(`/projects/${id}/versions/${activeVersion.version_id}/lock`, {
        reason: signoffForm.reason,
        password: signoffForm.password,
      }, { skipAuthRedirect: true })
      setActiveVersion(data)
      setVersions((items) => items.map((version) => (version.version_id === data.version_id ? data : version)))
      setSignoffForm({ reason: '', password: '' })
      showStatus('版本已完成簽核並鎖定。', 'success')
    } catch (error) {
      showStatus(errorText(error, '簽核失敗，請稍後再試。'), 'error')
    } finally {
      setLocking(false)
    }
  }

  return (
    <>
      <header className="ops-topbar">
        <div className="ops-brand">
          <span className="ops-brand-mark">睿</span>
          <span>睿程生醫 醫材追溯系統</span>
        </div>
        <nav className="ops-nav">
          <button onClick={() => navigate('/projects')}>專案列表</button>
          {user?.role === 'admin' && <button onClick={() => navigate('/settings')}>系統設定</button>}
          <button onClick={logout}>登出</button>
        </nav>
      </header>
      <div className="project-detail-page">
        {statusBanner && <div className={`status-banner ${statusBanner.type}`}>{statusBanner.message}</div>}
      <div className="project-detail-header">
        <button onClick={() => navigate('/projects')} style={secondaryButton}>← 專案列表</button>
        <div className="project-detail-title">
          <h1 style={{ marginBottom: 4 }}>{project?.name || `專案 #${id}`}</h1>
          <div style={{ color: '#66758f', fontSize: 13, fontWeight: 700 }}>{project?.description || '尚無描述'}</div>
        </div>
        {activeVersion && (
          <span style={{ fontSize: 12, fontWeight: 800, color: STATUS_COLOR[displayStatus(activeVersion, versions)], border: `1px solid ${STATUS_COLOR[displayStatus(activeVersion, versions)]}`, borderRadius: 999, padding: '4px 10px', whiteSpace: 'nowrap' }}>
            目前檢視 v{activeVersion.version_number}・{statusText(activeVersion, versions)}
          </span>
        )}
      </div>

      <div className="project-tabs">
        {tabs.map((item) => (
          <button
            key={item}
            onClick={() => (item === 'Traceability' ? navigate(`/projects/${id}/traceability`) : setTab(item))}
            style={selectedTab === item ? activeTabButton : tabButton}
          >
            {TAB_LABELS[item] || item}
          </button>
        ))}
      </div>

      {selectedTab === 'Status' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
            <Stat label="未簽核版本" value={draftVersions.length} tone={draftVersions.length ? '#fbbf24' : '#34d399'} note="等待醫師確認簽核的版本" />
            <Stat label="待處理回饋" value={pendingFeedbacks.length} tone={pendingFeedbacks.length ? '#fbbf24' : '#34d399'} note="還沒在新版處理的醫師回饋" />
            <Stat label="缺少報告" value={missingReports.length} tone={missingReports.length ? '#f87171' : '#34d399'} note="材料/檢驗/合規文件" />
            <Stat label="專案檔案" value={workspaceFiles.length} tone="#3b82f6" note="模型、文件與證書集中查看" />
          </div>

          <div className="project-overview-grid">
            <div style={panelStyle}>
              <h2 style={panelTitle}>待辦工作</h2>
              <TaskList
                tasks={[
                  ...draftVersions.map((version) => ({ key: `draft-${version.version_id}`, tone: '#fbbf24', title: `v${version.version_number} 尚未簽核`, detail: version.description || '請確認版本內容後簽核或重新上傳。' })),
                  ...pendingFeedbacks.slice(0, 4).map((feedback) => ({ key: `feedback-${feedback.feedback_id}`, tone: '#22c55e', title: `v${feedback.version_number} 有待處理回饋`, detail: feedback.content })),
                  ...missingReports.map((type) => ({ key: `report-${type}`, tone: '#f87171', title: `缺少${REPORT_TYPE_LABELS[type]}`, detail: '請補上報告，讓專案檔案脈絡完整。' })),
                ]}
              />
            </div>
            <div style={panelStyle}>
              <h2 style={panelTitle}>最近活動</h2>
              {recentActivities.length === 0 ? <Empty text="目前沒有活動紀錄。" /> : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {recentActivities.map((item) => (
                    <div key={item.key} style={{ border: '1px solid #dbe3ef', borderRadius: 8, padding: 10, background: '#f8fafc' }}>
                      <div style={{ color: '#172033', fontWeight: 800, fontSize: 13 }}>{item.title}</div>
                      <div style={{ color: '#66758f', fontSize: 12, marginTop: 4 }}>{item.detail}</div>
                      <div style={{ color: '#7b889b', fontSize: 11, marginTop: 5 }}>{formatDate(item.time)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div style={panelStyle}>
            <h2 style={panelTitle}>版本清單</h2>
            {versions.length === 0 ? <Empty text="目前沒有模型版本，請先上傳 STL。" /> : (
              <VersionList versions={versions} activeVersion={activeVersion} setActiveVersion={setActiveVersion} />
            )}
          </div>
        </div>
      )}

      {selectedTab === 'Files' && (
        <div style={{ display: 'grid', gap: 16 }}>
          {canEditProject && (
            <div className="project-upload-grid">
              <form onSubmit={uploadVersion} style={panelStyle}>
                <h2 style={panelTitle}>上傳 3D 模型</h2>
                <div style={noticeStyle}>上傳後系統會自動編版本號、驗證檔案完整性（SHA-256）並計算體積，完成後醫師就能審閱。</div>
                <label style={labelStyle}>材料</label>
                <select required value={uploadForm.material_id} onChange={(event) => setUploadForm((form) => ({ ...form, material_id: event.target.value }))} style={fieldStyle}>
                  <option value="">選擇材料</option>
                  {materials.map((material) => <option key={material.material_id} value={material.material_id}>{material.name}</option>)}
                </select>
                <label style={labelStyle}>父版本</label>
                <select value={uploadForm.parent_version_id} onChange={(event) => setUploadForm((form) => ({ ...form, parent_version_id: event.target.value, addressed: [] }))} style={fieldStyle}>
                  <option value="">無（第一版）</option>
                  {versions.map((version) => <option key={version.version_id} value={version.version_id}>v{version.version_number}{version.description ? `：${version.description.slice(0, 18)}` : ''}</option>)}
                </select>
                <label style={labelStyle}>版本說明</label>
                <input value={uploadForm.description} onChange={(event) => setUploadForm((form) => ({ ...form, description: event.target.value }))} style={fieldStyle} placeholder="這次版本改了什麼？" />
                {uploadForm.parent_version_id && (
                  <>
                    <label style={labelStyle}>這一版處理了哪些回饋？</label>
                    {parentFeedbacks.length === 0 ? (
                      <div style={{ color: '#66758f', fontSize: 12 }}>父版本沒有醫師回饋。</div>
                    ) : (
                      <div style={{ display: 'grid', gap: 6 }}>
                        {parentFeedbacks.map((feedback) => {
                          const checked = uploadForm.addressed.includes(feedback.feedback_id)
                          const done = feedback.status === 'converted'
                          return (
                            <label key={feedback.feedback_id} style={{ display: 'grid', gridTemplateColumns: '18px 1fr', gap: 8, alignItems: 'start', padding: '8px 10px', borderRadius: 8, border: `1px solid ${checked ? '#8fb4ff' : '#dbe3ef'}`, background: checked ? '#eef4ff' : '#f8fafc', cursor: done ? 'default' : 'pointer', opacity: done ? 0.6 : 1 }}>
                              <input
                                type="checkbox"
                                disabled={done}
                                checked={checked}
                                onChange={() => setUploadForm((form) => ({
                                  ...form,
                                  addressed: checked ? form.addressed.filter((value) => value !== feedback.feedback_id) : [...form.addressed, feedback.feedback_id],
                                }))}
                                style={{ marginTop: 2 }}
                              />
                              <span style={{ fontSize: 12, color: '#172033', lineHeight: 1.45 }}>
                                {feedback.content}
                                <span style={{ display: 'block', color: '#66758f', marginTop: 2 }}>{feedback.author_name || '醫師'}{done ? '・已在其他版本處理' : ''}</span>
                              </span>
                            </label>
                          )
                        })}
                      </div>
                    )}
                  </>
                )}
                <label style={labelStyle}>STL 檔案</label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', marginBottom: 16, border: '1px dashed #9fc9d4', borderRadius: 8, background: '#f5fcfe', cursor: 'pointer' }}>
                  <input type="file" accept=".stl" onChange={(event) => setUploadForm((form) => ({ ...form, file: event.target.files?.[0] || null }))} style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />
                  <span style={{ ...smallGhostButton, borderColor: '#008ca7', color: '#007f9c', fontWeight: 800 }}>選擇 STL 檔案</span>
                  <span style={{ color: uploadForm.file ? '#172033' : '#7b889b', fontSize: 13, overflowWrap: 'anywhere' }}>
                    {uploadForm.file ? `${uploadForm.file.name}（${(uploadForm.file.size / 1024 / 1024).toFixed(1)} MB）` : '尚未選擇檔案'}
                  </span>
                </label>
                {uploading && (
                  <div style={{ marginBottom: 14 }}>
                    <div style={{ height: 8, background: '#d7e0eb', borderRadius: 999, overflow: 'hidden' }}>
                      <div style={{ width: `${uploadProgress}%`, height: 8, background: '#3b82f6' }} />
                    </div>
                    <div style={{ color: '#66758f', fontSize: 12, marginTop: 6 }}>{uploadMessage}</div>
                  </div>
                )}
                <div style={{ color: canUpload ? '#137447' : '#a44b00', fontSize: 12, marginBottom: 10 }}>{uploadDisabledReason}</div>
                <button disabled={!canUpload} style={{ ...primaryButton, width: '100%', opacity: canUpload ? 1 : 0.55 }}>{uploading ? '上傳處理中…' : `上傳為 v${latestNumber + 1}`}</button>
              </form>

              <div style={panelStyle}>
                <h2 style={panelTitle}>上傳檢查表</h2>
                <Checklist
                  items={[
                    ['材料已選擇', Boolean(uploadForm.material_id), '模型版本必須綁定合法啟用材料。'],
                    ['父版本已確認', true, uploadForm.parent_version_id ? '將建立版本關聯。' : '第一版或無需繼承時可留空。'],
                    ['回應的回饋', !uploadForm.parent_version_id || uploadForm.addressed.length > 0, uploadForm.addressed.length ? `已勾選 ${uploadForm.addressed.length} 則，溯源圖會顯示這一版回應了哪些意見。` : '有父版本時，建議勾選這一版處理的醫師回饋。'],
                    ['版本說明已填寫', Boolean(uploadForm.description.trim()), '建議描述幾何或製程變更。'],
                    ['STL 檔案已選擇', Boolean(uploadForm.file), '僅接受 STL，較大檔案會分塊上傳。'],
                    ['背景處理', !uploading, uploading ? uploadMessage : '上傳後由背景程式合併分塊、驗證雜湊並計算體積。'],
                  ]}
                />
              </div>
            </div>
          )}

          <div style={panelStyle}>
            <h2 style={panelTitle}>專案檔案</h2>
            <WorkspaceFileList files={workspaceFiles} />
          </div>

          <div style={panelStyle}>
            <h2 style={panelTitle}>3D 模型版本</h2>
            {versions.length === 0 ? <Empty text="目前沒有模型版本。" /> : <VersionList versions={versions} activeVersion={activeVersion} setActiveVersion={setActiveVersion} />}
          </div>

          <div style={panelStyle}>
            <h2 style={panelTitle}>一般文件</h2>
            <ReportsPanel projectId={id} versionId={activeVersion?.version_id} canUpload={canUploadReports} />
          </div>
        </div>
      )}

      {selectedTab === 'Comments' && (
        <div className="project-review-grid">
          <div style={panelStyle}>
            <h2 style={panelTitle}>版本</h2>
            <VersionList versions={versions} activeVersion={activeVersion} setActiveVersion={setActiveVersion} />
          </div>
          <div className="project-viewer-frame">
            <Suspense fallback={<div style={{ display: 'grid', placeItems: 'center', height: '100%', color: '#cbd5e1' }}>正在載入 3D 檢視器...</div>}>
              <ModelViewer fileUrl={resolveModelUrl(activeVersion?.file_url)} projectId={id} versionId={activeVersion?.version_id} canWriteFeedback={canWriteFeedback && !isLocked && !isSuperseded} canModerate={canEditProject} currentUserId={user?.user_id} isLocked={isLocked} isSuperseded={isSuperseded} />
            </Suspense>
          </div>
          <div style={panelStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ ...panelTitle, marginBottom: 0 }}>回饋</h2>
            </div>
            {isLocked && <SignedOffCard version={activeVersion} />}
            {isSuperseded && <div style={{ marginBottom: 14, padding: 12, borderRadius: 8, background: '#f1f5f9', border: '1px solid #cbd5e1', color: '#475569', fontSize: 12, lineHeight: 1.6 }}>v{activeVersion.version_number} 已被新版本取代，這裡只保留當時的意見紀錄；新的意見與簽核請到最新版本。</div>}
            {canWriteFeedback && !isLocked && !isSuperseded && (
              <PendingFeedbackEditor
                projectId={id}
                versionId={activeVersion?.version_id}
                onSaved={() => {
                  setFeedbackNonce((value) => value + 1)
                  refreshWorkspace()
                }}
              />
            )}
            {canSignOff && !isSuperseded && activeVersion?.status !== 'locked' && activeVersion?.status !== 'uploading' && (
              <div style={{ display: 'grid', gap: 8, marginBottom: 14, padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #dbe3ef' }}>
                <textarea
                  value={signoffForm.reason}
                  onChange={(event) => setSignoffForm((value) => ({ ...value, reason: event.target.value }))}
                  placeholder="簽核理由（例如：孔位與弧度符合術前規劃）"
                  style={{ ...fieldStyle, minHeight: 68, resize: 'vertical', boxSizing: 'border-box' }}
                />
                <input
                  type="password"
                  value={signoffForm.password}
                  onChange={(event) => setSignoffForm((value) => ({ ...value, password: event.target.value }))}
                  placeholder="再次輸入密碼確認身分"
                  style={fieldStyle}
                />
                <button disabled={locking || !signoffForm.reason.trim() || !signoffForm.password} onClick={lockVersion} style={{ ...primaryButton, background: '#15803d', opacity: locking || !signoffForm.reason.trim() || !signoffForm.password ? 0.55 : 1 }}>{locking ? '簽核中…' : `簽核並鎖定 v${activeVersion?.version_number}`}</button>
              </div>
            )}
            <FeedbackPanel key={`${feedbackNonce}-${activeVersion?.status}`} projectId={id} versionId={activeVersion?.version_id} canWrite={canWriteFeedback && !isLocked && !isSuperseded} currentUserId={user?.user_id} canModerate={canEditProject} isLocked={isLocked} onChanged={refreshWorkspace} />
            <div style={{ marginTop: 16 }}>
              <h3 style={{ ...panelTitle, fontSize: 16 }}>專案留言總覽</h3>
              <WorkspaceCommentList comments={workspaceComments} />
            </div>
          </div>
        </div>
      )}

      {selectedTab === 'Timeline' && (
        <div style={panelStyle}>
          <h2 style={panelTitle}>專案時間線</h2>
          <TimelineList events={events} />
        </div>
      )}

      {selectedTab === 'Advanced' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={advancedIntroStyle}>
            <strong>專案進階資訊</strong>
            <span>這裡保留合規、工程與商務資料，但不放在日常工作台第一眼，避免使用者一進來就被後台功能淹沒。</span>
          </div>

          <section style={panelStyle}>
            <div className="advanced-section-heading">
              <div>
                <h2 style={panelTitle}>合規資料</h2>
                <p>報告、簽核狀態、材料證據與稽核紀錄集中放在這裡。</p>
              </div>
            </div>
            <div className="advanced-grid">
              <div>
                <h3 style={subPanelTitle}>報告與證明文件</h3>
                <ReportsPanel projectId={id} versionId={activeVersion?.version_id} canUpload={canUploadReports} />
              </div>
              <div>
                <h3 style={subPanelTitle}>稽核紀錄</h3>
                <AuditPanel />
              </div>
            </div>
          </section>

          <section style={panelStyle}>
            <div className="advanced-section-heading">
              <div>
                <h2 style={panelTitle}>工程資料</h2>
                <p>3D 版本、BOM、材料體積與產品組件資料集中在工程視角。</p>
              </div>
            </div>
            <div className="advanced-grid">
              <div>
                <h3 style={subPanelTitle}>模型版本</h3>
                <VersionList versions={versions} activeVersion={activeVersion} setActiveVersion={setActiveVersion} />
              </div>
              <div>
                <h3 style={subPanelTitle}>BOM 摘要</h3>
                <BOMPanel key={bomNonce} projectId={id} versionId={activeVersion?.version_id} />
              </div>
            </div>
            <div style={{ marginTop: 16 }}>
              <h3 style={subPanelTitle}>套組零件</h3>
              <ProductBOMTable product={projectProduct} />
            </div>
          </section>

          <section style={panelStyle}>
            <div className="advanced-section-heading">
              <div>
                <h2 style={panelTitle}>商務資料</h2>
                <p>成本、報價前資料與外部產品需求留在進階層，給需要的人使用。</p>
              </div>
              {user?.role === 'admin' && <button type="button" onClick={() => navigate('/product-admin')} style={smallGhostButton}>產品型錄管理</button>}
            </div>
            <CostsPanel projectId={id} onChanged={() => setBomNonce((value) => value + 1)} />
          </section>
        </div>
      )}

      {selectedTab === 'Members' && (
        <div style={panelStyle}>
          <h2 style={panelTitle}>成員</h2>
          <ProjectMembersPanel projectId={id} />
        </div>
      )}

      </div>
    </>
  )
}

function PendingFeedbackEditor({ projectId, versionId, onSaved }) {
  const { pendingPoint, setPendingPoint, addAnnotation } = useViewerStore()
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  if (!pendingPoint) {
    return (
      <div style={{ marginBottom: 14, padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px dashed #cfd9e8', color: '#66758f', fontSize: 12, lineHeight: 1.5 }}>
        在 3D 模型上點選要標註的位置，這裡就會出現回饋輸入框。
      </div>
    )
  }

  const cancel = () => {
    setPendingPoint(null)
    setText('')
  }

  const save = async () => {
    if (!text.trim() || !versionId || saving) return
    setSaving(true)
    setError('')
    try {
      const { data } = await api.post(`/projects/${projectId}/versions/${versionId}/feedbacks`, {
        content: text.trim(),
        coordinates: { x: pendingPoint.x, y: pendingPoint.y, z: pendingPoint.z },
      })
      addAnnotation(pendingPoint, data.content, data.feedback_id, data.author_id)
      setText('')
      onSaved?.()
    } catch (err) {
      setError(errorText(err, '回饋儲存失敗，請稍後再試。'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ display: 'grid', gap: 8, marginBottom: 14, padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px solid #8fb4ff' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
        <strong style={{ fontSize: 13, color: '#172033' }}>新增 3D 註記</strong>
        <span style={{ color: '#66758f', fontSize: 11, whiteSpace: 'nowrap' }}>
          X {pendingPoint.x.toFixed(1)} / Y {pendingPoint.y.toFixed(1)} / Z {pendingPoint.z.toFixed(1)}
        </span>
      </div>
      <textarea
        autoFocus
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') save()
          if (event.key === 'Escape') cancel()
        }}
        placeholder="輸入回饋內容..."
        style={{ ...fieldStyle, minHeight: 98, resize: 'vertical', boxSizing: 'border-box' }}
      />
      {error && <div style={{ color: '#b42318', fontSize: 12 }}>{error}</div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
        <span style={{ color: '#66758f', fontSize: 11 }}>橘色標記會停在你點選的位置。</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" onClick={cancel} style={smallGhostButton}>取消</button>
          <button type="button" onClick={save} disabled={!text.trim() || saving} style={{ ...smallGhostButton, background: text.trim() ? '#2f63e6' : '#d7e0eb', borderColor: text.trim() ? '#2f63e6' : '#d7e0eb', color: text.trim() ? '#fff' : '#5b6b82', fontWeight: 800 }}>{saving ? '儲存中…' : '儲存'}</button>
        </div>
      </div>
    </div>
  )
}

function SignedOffCard({ version }) {
  const snapshot = version?.signoff_user_snapshot || {}
  return (
    <div style={{ marginBottom: 14, padding: 12, borderRadius: 8, background: '#ecfdf3', border: '1px solid #9ee2bd', color: '#14532d', fontSize: 12, lineHeight: 1.6 }}>
      <strong style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>v{version.version_number} 已簽核鎖定</strong>
      <div>簽核人：{snapshot.name || `使用者 #${version.signed_off_by}`}{snapshot.role ? `（${ROLE_LABELS[snapshot.role] || snapshot.role}）` : ''}</div>
      <div>時間：{formatDate(version.signed_off_at)}</div>
      {version.signoff_reason && <div>理由：{version.signoff_reason}</div>}
      <div style={{ color: '#3f6b52', marginTop: 4 }}>鎖定後不能再新增標註或修改回饋；如需修改請上傳新版本。</div>
    </div>
  )
}

function TaskList({ tasks }) {
  if (tasks.length === 0) return <Empty text="目前沒有待辦事項。" />
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {tasks.slice(0, 8).map((task) => (
        <div key={task.key} style={{ border: '1px solid #dbe3ef', borderLeft: `4px solid ${task.tone}`, borderRadius: 8, padding: 10, background: '#f8fafc' }}>
          <div style={{ color: '#172033', fontWeight: 800, fontSize: 13 }}>{task.title}</div>
          <div style={{ color: '#66758f', fontSize: 12, marginTop: 4 }}>{task.detail}</div>
        </div>
      ))}
    </div>
  )
}

function Checklist({ items }) {
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {items.map(([label, done, detail]) => (
        <div key={label} style={{ display: 'grid', gridTemplateColumns: '22px 1fr', gap: 10, alignItems: 'start', padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #dbe3ef' }}>
          <span style={{ width: 18, height: 18, borderRadius: 999, display: 'grid', placeItems: 'center', background: done ? '#17a978' : '#d7e0eb', color: done ? '#fff' : '#5b6b82', fontSize: 12, fontWeight: 900 }}>
            {done ? '✓' : '·'}
          </span>
          <span>
            <div style={{ color: '#172033', fontWeight: 800, fontSize: 13 }}>{label}</div>
            <div style={{ color: '#66758f', fontSize: 12, marginTop: 3 }}>{detail}</div>
          </span>
        </div>
      ))}
    </div>
  )
}

function VersionList({ versions, activeVersion, setActiveVersion }) {
  if (versions.length === 0) return <Empty text="目前沒有版本。" />
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {versions.map((version) => (
        <button
          key={version.version_id}
          onClick={() => setActiveVersion(version)}
          style={{
            textAlign: 'left',
            padding: 12,
            borderRadius: 8,
            cursor: 'pointer',
            color: '#172033',
            background: activeVersion?.version_id === version.version_id ? '#e6fbff' : '#f8fafc',
            border: `1px solid ${activeVersion?.version_id === version.version_id ? '#5cc6dc' : '#dbe3ef'}`,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
            <strong>v{version.version_number}</strong>
            <span style={{ color: STATUS_COLOR[displayStatus(version, versions)], fontSize: 12, fontWeight: 800 }}>{statusText(version, versions)}</span>
          </div>
          <div style={{ color: '#66758f', fontSize: 12, marginTop: 4 }}>{version.description || '尚無描述'}</div>
          <div style={{ color: '#7b889b', fontSize: 11, marginTop: 4 }}>{formatDate(version.timestamp)}・SHA-256 {String(version.hash_value || '').slice(0, 8)}</div>
          {version.mesh_closed === false && (
            <div style={{ color: '#b45309', fontSize: 11, fontWeight: 700, marginTop: 4 }}>網格未封閉（有破洞），體積與材料成本僅供參考</div>
          )}
        </button>
      ))}
    </div>
  )
}

function WorkspaceFileList({ files }) {
  if (!files.length) return <Empty text="目前沒有專案檔案。" />
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {files.map((file) => (
        <div key={file.item_id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 12, alignItems: 'center', border: '1px solid #dbe3ef', borderRadius: 8, padding: 12, background: '#f8fafc' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ color: '#172033', fontWeight: 900, overflowWrap: 'anywhere' }}>
              {file.name}
              {file.version_number ? <span style={{ color: '#66758f', fontSize: 12, marginLeft: 8 }}>v{file.version_number}</span> : null}
            </div>
            <div style={{ color: '#66758f', fontSize: 12, marginTop: 4 }}>
              {file.file_type === 'model' ? 'STL 模型' : file.file_type} · {itemStatusLabel(file.status)} · {formatDate(file.created_at)}
            </div>
          </div>
          <span className={`ops-status ${file.status === 'locked' || file.status === 'signed_off' ? 'success' : file.status === 'uploading' ? 'warning' : 'info'}`}>{sourceLabel(file.source)}</span>
        </div>
      ))}
    </div>
  )
}

function WorkspaceCommentList({ comments }) {
  if (!comments.length) return <Empty text="目前沒有留言。" />
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {comments.map((comment) => (
        <div key={comment.item_id} style={{ border: '1px solid #dbe3ef', borderRadius: 8, padding: 12, background: '#f8fafc' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
            <strong style={{ color: '#172033', fontSize: 13 }}>{sourceLabel(comment.source)}</strong>
            <span className={`ops-status ${comment.status === 'resolved' || comment.status === 'converted' ? 'success' : 'warning'}`}>{itemStatusLabel(comment.status)}</span>
          </div>
          <div style={{ color: '#324156', fontSize: 13, marginTop: 8, lineHeight: 1.5 }}>{comment.body}</div>
          <div style={{ color: '#66758f', fontSize: 11, marginTop: 7 }}>{formatDate(comment.created_at || comment.resolved_at)}</div>
        </div>
      ))}
    </div>
  )
}

function TimelineList({ events }) {
  if (!events.length) return <Empty text="目前沒有時間線事件。" />
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {events.map((event) => (
        <div key={event.event_id} style={{ display: 'grid', gridTemplateColumns: '92px minmax(0, 1fr)', gap: 14, border: '1px solid #dbe3ef', borderRadius: 8, padding: 12, background: '#f8fafc' }}>
          <div style={{ color: '#66758f', fontSize: 12, fontWeight: 800 }}>{formatDate(event.created_at)}</div>
          <div style={{ minWidth: 0 }}>
            <div style={{ color: '#172033', fontWeight: 900 }}>{event.summary}</div>
            <div style={{ color: '#66758f', fontSize: 12, marginTop: 4 }}>{eventLabel(event.event_type)}</div>
          </div>
        </div>
      ))}
    </div>
  )
}

function ProductBOMTable({ product }) {
  if (!product) return <Empty text="這個專案尚未連結產品套組；可在進階設定中維護產品型錄與組件。" />

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', marginBottom: 12 }}>
        <div>
          <strong style={{ color: '#172033' }}>{product.name}</strong>
          <div style={{ color: '#66758f', fontSize: 12, marginTop: 3 }}>{product.sku}</div>
        </div>
        <span className="ops-status info">{product.bom_items.length} 個組件</span>
      </div>
      <div className="ops-table-wrap">
        <table className="ops-table">
          <thead>
            <tr>
              <th>組件</th>
              <th>來源</th>
              <th>數量</th>
              <th>供應商</th>
              <th>單價</th>
              <th>文件</th>
            </tr>
          </thead>
          <tbody>
            {product.bom_items.map((item) => (
              <tr key={item.item_id}>
                <td>{item.component.name}<div className="ops-muted">{item.note}</div></td>
                <td><span className={`ops-status ${item.component.source_type === 'self_made' ? 'info' : 'warning'}`}>{SOURCE_LABELS[item.component.source_type] || item.component.source_type}</span></td>
                <td>{item.quantity} {item.unit}</td>
                <td>{item.component.supplier_name || '-'}</td>
                <td>{item.component.unit_cost ? `$${Number(item.component.unit_cost).toFixed(2)}` : '-'}</td>
                <td>{item.component.requires_certificate ? '需文件' : '不需文件'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Empty({ text }) {
  return <div style={{ color: '#66758f', border: '1px dashed #cfd9e8', borderRadius: 8, padding: 18, textAlign: 'center', background: '#f8fafc' }}>{text}</div>
}

const panelStyle = { background: '#fff', border: '1px solid #dbe3ef', borderRadius: 8, padding: 18, boxShadow: '0 2px 9px rgba(23, 32, 51, 0.05)' }
const panelTitle = { fontSize: 18, marginBottom: 14, color: '#172033' }
const subPanelTitle = { fontSize: 15, margin: '0 0 12px', color: '#172033' }
const advancedIntroStyle = { display: 'grid', gap: 5, background: '#eef4ff', border: '1px solid #c9dafc', borderRadius: 8, padding: 14, color: '#2856c8', fontSize: 13, lineHeight: 1.5 }
const labelStyle = { display: 'block', color: '#66758f', fontSize: 12, marginBottom: 6, marginTop: 12, fontWeight: 800 }
const fieldStyle = { width: '100%', padding: '9px 10px', borderRadius: 6, border: '1px solid #d2dbe8', background: '#f8fafc', color: '#172033' }
const noticeStyle = { border: '1px solid #c9dafc', borderRadius: 8, padding: 10, background: '#edf4ff', color: '#2856c8', fontSize: 12, lineHeight: 1.5, marginBottom: 12 }
const primaryButton = { padding: '8px 14px', borderRadius: 6, border: 'none', background: '#008ca7', color: '#fff', cursor: 'pointer', fontWeight: 800 }
const secondaryButton = { padding: '8px 14px', borderRadius: 6, border: '1px solid #d2dbe8', background: '#fff', color: '#334155', cursor: 'pointer', fontWeight: 800 }
const tabButton = { padding: '8px 12px', borderRadius: 6, border: '1px solid transparent', background: '#f4f6fa', color: '#324156', cursor: 'pointer', fontWeight: 800 }
const activeTabButton = { ...tabButton, background: '#008ca7', color: '#fff', border: '1px solid #008ca7' }
const smallGhostButton = { border: '1px solid #d2dbe8', background: '#fff', color: '#324156', borderRadius: 6, padding: '6px 10px', cursor: 'pointer', fontSize: 12 }
