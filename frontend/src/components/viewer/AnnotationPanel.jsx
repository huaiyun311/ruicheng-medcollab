import { useState } from 'react'
import useViewerStore from '../../store/viewerStore'

export default function AnnotationPanel({ onDelete, onUpdate, onClose, canEdit = () => false, compact = false, error = '' }) {
  const { annotations, focusedAnnotationId, setFocusedAnnotationId } = useViewerStore()
  const [editingId, setEditingId] = useState(null)
  const [draft, setDraft] = useState('')

  const startEdit = (annotation) => {
    setEditingId(annotation.id)
    setDraft(annotation.text)
  }

  const save = async () => {
    if (!editingId || !draft.trim()) return
    await onUpdate(editingId, draft.trim())
    setEditingId(null)
    setDraft('')
  }

  return (
    <div style={{
      position: 'absolute',
      zIndex: 7,
      ...(compact
        ? { left: 12, right: 12, bottom: 48, maxHeight: '45%' }
        : { top: 60, right: 12, width: 340, maxHeight: 'calc(100% - 120px)' }),
      overflowY: 'auto',
      background: 'rgba(15,23,42,0.94)',
      border: '1px solid #334155',
      borderRadius: 10,
      padding: '10px 14px',
      color: '#f1f5f9',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 800 }}>模型標註（{annotations.length}）</span>
        {onClose && <button type="button" onClick={onClose} style={ghostButton} aria-label="關閉標註">✕</button>}
      </div>
      {error && <div style={{ color: '#fecaca', fontSize: 12, marginBottom: 8 }}>{error}</div>}
      {annotations.length === 0 && <div style={{ fontSize: 12, color: '#94a3b8', paddingBottom: 4 }}>這個版本還沒有模型標註。</div>}
      {annotations.map((annotation, index) => (
        <div
          key={annotation.id}
          onMouseEnter={() => setFocusedAnnotationId(annotation.id)}
          onMouseLeave={() => setFocusedAnnotationId(null)}
          style={{ borderBottom: '1px solid #1f2937', padding: '6px 0 8px', marginBottom: 4, background: focusedAnnotationId === annotation.id ? 'rgba(245,158,11,0.08)' : 'transparent' }}
        >
          {editingId === annotation.id ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                style={{ width: '100%', minHeight: 72, boxSizing: 'border-box', borderRadius: 6, border: '1px solid #334155', background: '#0f172a', color: '#f8fafc', padding: 8 }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" onClick={() => setEditingId(null)} style={ghostButton}>取消</button>
                <button type="button" onClick={save} style={primaryButton}>儲存</button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <span style={pinBadge}>{index + 1}</span>
                <div style={{ fontSize: 13, lineHeight: 1.45 }}>
                  {annotation.text}
                  {annotation.authorName && <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>{annotation.authorName}</div>}
                </div>
              </div>
              {canEdit(annotation) && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button type="button" onClick={() => startEdit(annotation)} style={ghostButton}>編輯</button>
                  <button type="button" onClick={() => onDelete(annotation.id)} style={{ ...ghostButton, color: '#fecaca', borderColor: '#7f1d1d' }}>刪除</button>
                </div>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

const pinBadge = {
  flex: '0 0 auto',
  width: 20,
  height: 20,
  borderRadius: 999,
  display: 'grid',
  placeItems: 'center',
  background: '#f59e0b',
  color: '#1f1300',
  fontSize: 11,
  fontWeight: 900,
}

const ghostButton = {
  border: '1px solid #334155',
  background: '#0f172a',
  color: '#cbd5e1',
  borderRadius: 6,
  padding: '4px 9px',
  cursor: 'pointer',
  fontSize: 12,
}

const primaryButton = {
  ...ghostButton,
  background: '#2563eb',
  borderColor: '#3b82f6',
  color: '#fff',
  fontWeight: 700,
}
