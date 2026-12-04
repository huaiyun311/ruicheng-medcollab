import { useEffect, useMemo, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import ReactFlow, { Background, Controls, Handle, MiniMap, MarkerType, Position, useEdgesState, useNodesState } from 'reactflow'
import 'reactflow/dist/style.css'
import api from '../api/client'
import { formatDateTime, FEEDBACK_STATUS_LABELS as FEEDBACK_LABELS, ROLE_LABELS, VERSION_STATUS_LABELS } from '../utils/format'

const STATUS_LABELS = VERSION_STATUS_LABELS
const FEEDBACK_STATUS_LABELS = FEEDBACK_LABELS
const REPORT_TYPE_LABELS = {
  material_test: '材料測試',
  inspection: '檢驗報告',
  regulatory: '法規文件',
  manufacturing: '製造文件',
  compliance: '合規文件',
  sterilization: '滅菌文件',
}

const KIND_META = {
  model_version: { label: '模型版本', color: '#2f63e6', row: 0 },
  feedback: { label: '醫師回饋', color: '#17a978', row: 1 },
  report: { label: '報告文件', color: '#f5a70a', row: 2 },
}

function versionNumber(node) {
  const match = String(node.data?.label || '').match(/v(\d+)/i)
  return match ? Number(match[1]) : 0
}

const formatDate = (value) => formatDateTime(value)

function compactText(value, length = 70) {
  if (!value) return ''
  return value.length > length ? `${value.slice(0, length)}...` : value
}

const CHILD_W = 300
const VERSION_GAP = 120

function TraceCard({ data }) {
  const hidden = { opacity: 0, width: 8, height: 8 }
  return (
    <>
      <Handle type="target" position={Position.Left} id="left" style={hidden} isConnectable={false} />
      <Handle type="target" position={Position.Top} id="top" style={hidden} isConnectable={false} />
      {data.body}
      <Handle type="source" position={Position.Right} id="right" style={hidden} isConnectable={false} />
      <Handle type="source" position={Position.Bottom} id="bottom" style={hidden} isConnectable={false} />
    </>
  )
}

const NODE_TYPES = { trace: TraceCard }

function layoutGraph(traceData) {
  const rawNodes = traceData.nodes || []
  const rawEdges = traceData.edges || []
  const versions = rawNodes.filter((node) => node.data?.kind === 'model_version').sort((a, b) => versionNumber(a) - versionNumber(b))
  const isVersion = (id) => versions.some((node) => node.id === id)

  // 每個版本底下排它處理的回饋與報告；欄寬依子節點數量決定，避免卡片互相重疊。
  const childrenOf = new Map(versions.map((node) => [node.id, { feedback: [], report: [] }]))
  const orphans = []
  rawNodes.forEach((node) => {
    const kind = node.data?.kind
    if (kind !== 'feedback' && kind !== 'report') return
    const source = rawEdges.find((edge) => edge.target === node.id && isVersion(edge.source))?.source
    if (source && childrenOf.has(source)) childrenOf.get(source)[kind].push(node.id)
    else orphans.push(node.id)
  })

  const positions = new Map()
  let cursor = 0
  versions.forEach((node) => {
    const kids = childrenOf.get(node.id)
    const columns = Math.max(1, kids.feedback.length, kids.report.length)
    const width = columns * CHILD_W
    const center = cursor + width / 2
    positions.set(node.id, { x: center - 130, y: 0 })
    ;[['feedback', 230], ['report', 470]].forEach(([kind, y]) => {
      const list = kids[kind]
      list.forEach((id, index) => positions.set(id, { x: center - (list.length * CHILD_W) / 2 + index * CHILD_W + 10, y }))
    })
    cursor += width + VERSION_GAP
  })
  orphans.forEach((id, index) => positions.set(id, { x: index * CHILD_W, y: 700 }))

  const latestVersion = Math.max(0, ...versions.map(versionNumber))
  const nodes = rawNodes.map((node) => {
    const meta = KIND_META[node.data?.kind] || KIND_META.model_version
    const superseded = node.data?.kind === 'model_version' && node.data?.status === 'draft' && versionNumber(node) < latestVersion
    return {
      ...node,
      type: 'trace',
      position: positions.get(node.id) || node.position || { x: 0, y: 0 },
      data: {
        ...node.data,
        superseded,
        title: node.data?.label,
        body: <TraceNode data={{ ...node.data, superseded }} meta={meta} />,
      },
      style: {
        borderRadius: 8,
        padding: 0,
        width: node.data?.kind === 'model_version' ? 260 : 280,
        background: '#fff',
        border: `1px solid ${meta.color}`,
        color: '#172033',
        boxShadow: '0 10px 26px rgba(23, 32, 51, 0.12)',
      },
    }
  })

  const edges = rawEdges.map((edge) => {
    const stroke = edge.style?.stroke || '#64748b'
    const isVersionEdge = edge.label === 'previous version'
    // 後端的版本邊是「新版 → 前一版」；畫面上改成由左到右「舊版 → 新版」，比較好讀。
    const base = isVersionEdge
      ? { ...edge, source: edge.target, target: edge.source, sourceHandle: 'right', targetHandle: 'left' }
      : { ...edge, sourceHandle: 'bottom', targetHandle: 'top' }
    return {
      ...base,
      type: isVersionEdge ? 'straight' : 'smoothstep',
      label: translateEdge(edge.label),
      markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
      style: {
        stroke,
        strokeWidth: isVersionEdge ? 2.5 : 2,
        strokeDasharray: edge.label === 'report' ? '8 7' : undefined,
      },
      labelStyle: { fontSize: 11, fill: '#324156', fontWeight: 800 },
      labelBgStyle: { fill: '#f8fafc', fillOpacity: 0.95 },
    }
  })

  return { nodes, edges }
}

function TraceNode({ data, meta }) {
  const isVersion = data.kind === 'model_version'
  const isReport = data.kind === 'report'
  const signoffName = data.signoff_user_snapshot?.name
  return (
    <div style={{ padding: 12, textAlign: 'left' }}>
      <div style={{ color: meta.color, fontSize: 11, fontWeight: 900, letterSpacing: 0 }}>{meta.label}</div>
      <div style={{ fontWeight: 900, fontSize: 16, marginTop: 5 }}>{data.kind === 'feedback' ? `回饋 #${String(data.label).replace(/\D/g, '')}` : data.label}</div>
      {isVersion && (
        <>
          <div style={{ color: data.status === 'locked' ? '#137447' : data.superseded ? '#64748b' : '#a44b00', fontSize: 12, marginTop: 4, fontWeight: 700 }}>{data.superseded ? '已被新版取代' : (STATUS_LABELS[data.status] || data.status)}</div>
          {data.description && <div style={{ color: '#324156', fontSize: 12, marginTop: 4 }}>{compactText(data.description, 40)}</div>}
          <div style={{ color: '#66758f', fontSize: 11, marginTop: 4 }}>{formatDate(data.timestamp)}</div>
          {signoffName && <div style={{ color: '#137447', fontSize: 11, marginTop: 4, fontWeight: 700 }}>簽核：{signoffName}</div>}
        </>
      )}
      {data.kind === 'feedback' && (
        <>
          <div style={{ color: '#324156', fontSize: 12, marginTop: 5 }}>{compactText(data.content, 58)}</div>
          <div style={{ color: '#66758f', fontSize: 11, marginTop: 5 }}>{data.author_name || '醫師'}{data.raised_on_version ? `・提出於 v${data.raised_on_version}` : ''}</div>
          <div style={{ color: data.status === 'converted' ? '#137447' : '#a44b00', fontSize: 11, marginTop: 5, fontWeight: 700 }}>{FEEDBACK_STATUS_LABELS[data.status] || data.status}</div>
        </>
      )}
      {isReport && (
        <>
          <div style={{ color: '#324156', fontSize: 12, marginTop: 5 }}>{REPORT_TYPE_LABELS[data.report_type] || data.report_type || '未分類'}</div>
          <div style={{ color: '#66758f', fontSize: 11, marginTop: 5 }}>{formatDate(data.created_at)}</div>
        </>
      )}
    </div>
  )
}

export default function TraceabilityPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [project, setProject] = useState(null)
  const [versions, setVersions] = useState([])
  const [selectedVersionId, setSelectedVersionId] = useState(null)
  const [selectedNode, setSelectedNode] = useState(null)
  const [nodes, setNodes, onNodesChange] = useNodesState([])
  const [edges, setEdges, onEdgesChange] = useEdgesState([])

  useEffect(() => {
    api.get(`/projects/${id}`).then((response) => setProject(response.data)).catch(() => setProject(null))
    api.get(`/projects/${id}/versions`).then((response) => {
      setVersions(response.data)
      if (response.data.length > 0) setSelectedVersionId(response.data[response.data.length - 1].version_id)
    }).catch(() => setVersions([]))
  }, [id])

  useEffect(() => {
    if (!selectedVersionId) return
    api.get(`/projects/${id}/versions/${selectedVersionId}/traceability`).then((response) => {
      const graph = layoutGraph(response.data)
      setNodes(graph.nodes)
      setEdges(graph.edges)
      setSelectedNode(graph.nodes.find((node) => node.id === `version-${selectedVersionId}`) || graph.nodes[0] || null)
    })
  }, [id, selectedVersionId, setEdges, setNodes])

  const summary = useMemo(() => ({
    versions: nodes.filter((node) => node.data?.kind === 'model_version').length,
    feedbacks: nodes.filter((node) => node.data?.kind === 'feedback').length,
    reports: nodes.filter((node) => node.data?.kind === 'report').length,
  }), [nodes])

  return (
    <div className="trace-page">
      <div className="trace-header">
        <button onClick={() => navigate(`/projects/${id}`)} style={secondaryButton}>← 回專案</button>
        <div>
          <h2 style={{ margin: 0 }}>{project?.name || `專案 #${id}`} / 溯源圖</h2>
          <div style={{ color: '#66758f', fontSize: 12, marginTop: 3 }}>
            每一版從哪一版改來、回應了哪些醫師意見、由誰簽核
          </div>
        </div>
        {versions.length > 0 && (
          <select
            value={selectedVersionId || ''}
            onChange={(event) => setSelectedVersionId(Number(event.target.value))}
            className="trace-select"
          >
            {versions.map((version) => (
              <option key={version.version_id} value={version.version_id}>
                v{version.version_number} / {STATUS_LABELS[version.status] || version.status}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="trace-layout">
        <div style={{ position: 'relative', minHeight: 0 }}>
          {versions.length === 0 ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#64748b' }}>
              目前沒有模型版本可供溯源。
            </div>
          ) : (
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              nodeTypes={NODE_TYPES}
              onNodeClick={(_, node) => setSelectedNode(node)}
              fitView
              fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
              minZoom={0.25}
              style={{ background: '#f8fafc' }}
            >
              <Background color="#d7e0eb" gap={20} />
              <Controls />
              <MiniMap
                nodeColor={(node) => (KIND_META[node.data?.kind] || KIND_META.model_version).color}
                style={{ background: '#fff', border: '1px solid #dbe3ef' }}
              />
            </ReactFlow>
          )}
        </div>

        <aside className="trace-aside">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 18 }}>
            <MiniStat label="版本" value={summary.versions} color="#2f63e6" />
            <MiniStat label="回饋" value={summary.feedbacks} color="#137447" />
            <MiniStat label="報告" value={summary.reports} color="#a44b00" />
          </div>
          <h3 style={{ margin: '0 0 14px' }}>節點資訊</h3>
          <NodeDetails node={selectedNode} />
          <div style={{ marginTop: 24, paddingTop: 18, borderTop: '1px solid #dbe3ef' }}>
            <h4 style={{ margin: '0 0 10px' }}>圖例</h4>
            {Object.entries(KIND_META).map(([kind, meta]) => (
              <div key={kind} style={{ display: 'flex', alignItems: 'center', gap: 9, color: '#324156', fontSize: 13, marginBottom: 8 }}>
                <span style={{ width: 10, height: 10, borderRadius: 999, background: meta.color }} />
                {meta.label}
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}

function MiniStat({ label, value, color }) {
  return (
    <div style={{ border: '1px solid #dbe3ef', borderRadius: 8, padding: 10, background: '#f8fafc' }}>
      <div style={{ color: '#66758f', fontSize: 11 }}>{label}</div>
      <div style={{ color, fontSize: 20, fontWeight: 900, marginTop: 4 }}>{value}</div>
    </div>
  )
}

function NodeDetails({ node }) {
  if (!node) return <p style={{ color: '#64748b', fontSize: 13 }}>選擇節點查看詳細資料。</p>

  const data = node.data || {}
  const rows = [
    ['類型', KIND_META[data.kind]?.label || data.kind],
    ['標題', data.kind === 'feedback' ? `回饋 #${String(data.title || data.label).replace(/\D/g, '')}` : (data.title || data.label)],
    ['狀態', data.kind === 'feedback' ? FEEDBACK_STATUS_LABELS[data.status] : (data.superseded ? '已被新版取代' : STATUS_LABELS[data.status])],
    ['建立時間', formatDate(data.timestamp || data.created_at)],
    ['簽核者', data.signoff_user_snapshot?.name ? `${data.signoff_user_snapshot.name}（${ROLE_LABELS[data.signoff_user_snapshot.role] || data.signoff_user_snapshot.role}）` : undefined],
    ['簽核時間', formatDate(data.signed_off_at)],
    ['簽核理由', data.signoff_reason],
    ['報告類型', REPORT_TYPE_LABELS[data.report_type] || data.report_type],
    ['提出者', data.author_name],
    ['提出於', data.raised_on_version ? `v${data.raised_on_version}` : undefined],
    ['內容', data.content],
    ['SHA-256', data.hash_value],
  ].filter(([, value]) => value !== undefined && value !== null && value !== '' && value !== '未記錄')

  return (
    <div>
      {rows.map(([label, value]) => (
        <div key={label} style={{ marginBottom: 14 }}>
          <div style={{ color: '#66758f', fontSize: 12 }}>{label}</div>
          <div style={{ color: '#172033', fontSize: 13, wordBreak: label === 'SHA-256' ? 'break-all' : 'normal', marginTop: 3 }}>{value}</div>
        </div>
      ))}
      {data.file_url && (
        <a href={data.file_url} target="_blank" rel="noreferrer" style={{ display: 'inline-block', color: '#2f63e6', fontSize: 13, marginTop: 4 }}>
          開啟報告檔案
        </a>
      )}
    </div>
  )
}

function translateEdge(label) {
  return ({ 'previous version': '改版', feedback: '回應', report: '附件報告' })[label] || label
}

const secondaryButton = { padding: '8px 14px', borderRadius: 6, border: '1px solid #d2dbe8', background: '#fff', color: '#334155', cursor: 'pointer', fontWeight: 800, whiteSpace: 'nowrap' }
