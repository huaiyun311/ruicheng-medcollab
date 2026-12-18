import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../api/client'
import useAuthStore from '../store/authStore'
import { formatRelative, serverTime, ROLE_LABELS } from '../utils/format'

const PROJECT_STATUS_LABELS = { active: '追蹤中', archived: '已封存' }
const VERSION_STATUS_LABELS = { draft: '待簽核', locked: '已簽核', uploading: '處理中' }

function formatStatus(status, labels = VERSION_STATUS_LABELS) {
  if (!status) return '無版本'
  return labels[status] || status.replace('_', ' ')
}

function statusTone(status) {
  if (status === 'locked') return 'success'
  if (status === 'uploading') return 'info'
  if (status === 'draft') return 'warning'
  if (status === 'archived') return 'muted'
  return 'info'
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState([])
  const [projectMeta, setProjectMeta] = useState({})
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [productName, setProductName] = useState('')
  const [materialName, setMaterialName] = useState('')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [versionFilter, setVersionFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const { logout, user } = useAuthStore()
  const navigate = useNavigate()

  useEffect(() => {
    api.get('/projects/')
      .then(async (projectsResponse) => {
        const items = projectsResponse.data
        setProjects(items)

        const versionRows = await Promise.all(
          items.map((project) => (
            api.get(`/projects/${project.project_id}/versions`)
              .then((versionsResponse) => [project.project_id, versionsResponse.data])
              .catch(() => [project.project_id, []])
          )),
        )

        setProjectMeta(Object.fromEntries(versionRows))
      })
      .finally(() => setLoading(false))
  }, [])

  const rows = useMemo(() => projects.map((project) => {
    const versions = projectMeta[project.project_id] || []
    const sortedVersions = [...versions].sort((a, b) => {
      const versionDelta = Number(a.version_number || 0) - Number(b.version_number || 0)
      if (versionDelta !== 0) return versionDelta
      return serverTime(a.timestamp) - serverTime(b.timestamp)
    })
    const latest = sortedVersions[sortedVersions.length - 1]
    return { project, versions, latest }
  }), [projectMeta, projects])

  const dashboard = useMemo(() => {
    return {
      projectCount: rows.length,
      pendingCount: rows.filter((row) => row.latest?.status === 'draft').length,
      activeCount: rows.filter((row) => row.project.status === 'active').length,
      lockedCount: rows.filter((row) => row.latest?.status === 'locked').length,
    }
  }, [rows])

  const filteredRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    return rows.filter(({ project, latest }) => {
      const matchesQuery = !normalizedQuery || [project.name, project.description, latest?.description]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(normalizedQuery))
      const matchesProjectStatus = statusFilter === 'all' || project.status === statusFilter
      const matchesVersionStatus = versionFilter === 'all' || latest?.status === versionFilter
      return matchesQuery && matchesProjectStatus && matchesVersionStatus
    })
  }, [query, rows, statusFilter, versionFilter])

  const createProject = async (event) => {
    event.preventDefault()
    const { data } = await api.post('/projects/', {
      name,
      description: description || null,
      product_name: productName || null,
      material_name: materialName || null,
    })
    setProjects((items) => [...items, data])
    setProjectMeta((items) => ({ ...items, [data.project_id]: [] }))
    setName('')
    setDescription('')
    setProductName('')
    setMaterialName('')
  }

  const clearFilters = () => {
    setQuery('')
    setStatusFilter('all')
    setVersionFilter('all')
  }

  return (
    <div className="ops-page">
      <header className="ops-topbar">
        <div className="ops-brand">
          <span className="ops-brand-mark">睿</span>
          <span>睿程生醫 醫材追溯系統</span>
        </div>
        <nav className="ops-nav">
          {user?.name && <span className="ops-user-chip">{user.name}・{ROLE_LABELS[user.role] || user.role}</span>}
          {user?.role === 'admin' && <button onClick={() => navigate('/settings')}>系統設定</button>}
          <button onClick={logout}>登出</button>
        </nav>
      </header>

      <main className="ops-main">
        <section className="ops-title-row">
          <div>
            <h1>專案管理</h1>
            <p>每個專案集中管理 3D 模型版本、醫師回饋與簽核紀錄。</p>
          </div>
        </section>

        <section className="ops-metrics" aria-label="專案統計">
          <MetricCard label="總專案數" value={dashboard.projectCount} tone="purple" />
          <MetricCard label="待簽核" value={dashboard.pendingCount} tone="amber" />
          <MetricCard label="追蹤中" value={dashboard.activeCount} tone="blue" />
          <MetricCard label="已簽核" value={dashboard.lockedCount} tone="green" />
        </section>

        <section className="ops-panel">
          {user?.role !== 'vendor' && <form className="ops-create-row" onSubmit={createProject}>
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="新專案名稱" required />
            <input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="描述或合規情境" />
            <input value={productName} onChange={(event) => setProductName(event.target.value)} placeholder="器材或產品名稱" />
            <input value={materialName} onChange={(event) => setMaterialName(event.target.value)} placeholder="主要材料" />
            <button type="submit" className="ops-primary">新增專案</button>
          </form>}

          <div className="ops-filter-row">
            <div className="ops-search">
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜尋專案名稱、版本說明或醫材情境..." />
              <button type="button" aria-label="搜尋">查詢</button>
            </div>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">所有專案</option>
              <option value="active">追蹤中</option>
              <option value="archived">已封存</option>
            </select>
            <select value={versionFilter} onChange={(event) => setVersionFilter(event.target.value)}>
              <option value="all">所有版本狀態</option>
              <option value="draft">待簽核</option>
              <option value="uploading">處理中</option>
              <option value="locked">已簽核</option>
            </select>
            <button type="button" className="ops-secondary" onClick={clearFilters}>清除篩選</button>
          </div>
        </section>

        <section className="ops-table-panel">
          <div className="ops-section-heading">
            <h2>醫材專案追溯列表</h2>
            <span>{filteredRows.length} 筆</span>
          </div>

          {loading ? (
            <div className="ops-empty">正在載入專案...</div>
          ) : filteredRows.length === 0 ? (
            <div className="ops-empty">沒有符合條件的專案。</div>
          ) : (
            <div className="ops-table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>專案名稱</th>
                    <th>器材/材料</th>
                    <th>專案狀態</th>
                    <th>最新版本</th>
                    <th>版本狀態</th>
                    <th>版本數</th>
                    <th>最後更新</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map(({ project, versions, latest }) => (
                    <tr key={project.project_id}>
                      <td data-label="專案名稱">
                        <button className="ops-link-button" onClick={() => navigate(`/projects/${project.project_id}`)}>
                          {project.name}
                        </button>
                        <div className="ops-muted">{project.description || '尚無描述'}</div>
                      </td>
                      <td data-label="器材/材料">
                        {project.product_name || '未設定'}
                        <div className="ops-muted">{project.material_name || '材料未設定'}</div>
                      </td>
                      <td data-label="專案狀態"><StatusPill tone={statusTone(project.status)}>{formatStatus(project.status, PROJECT_STATUS_LABELS)}</StatusPill></td>
                      <td data-label="最新版本">{latest ? `v${latest.version_number}` : '無'}</td>
                      <td data-label="版本狀態"><StatusPill tone={statusTone(latest?.status)}>{formatStatus(latest?.status)}</StatusPill></td>
                      <td data-label="版本數">{versions.length}</td>
                      <td data-label="最後更新">{latest?.timestamp ? formatRelative(latest.timestamp) : '未記錄'}</td>
                      <td data-label="操作">
                        <button className="ops-row-action" onClick={() => navigate(`/projects/${project.project_id}`)}>查看詳情</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

function MetricCard({ label, value, tone }) {
  return (
    <div className={`ops-metric ${tone}`}>
      <div className="ops-metric-icon">{label.slice(0, 1)}</div>
      <div>
        <strong>{value}</strong>
        <span>{label}</span>
      </div>
    </div>
  )
}

function StatusPill({ tone, children }) {
  return <span className={`ops-status ${tone}`}>{children}</span>
}
