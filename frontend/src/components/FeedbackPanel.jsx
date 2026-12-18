import { useEffect, useState } from 'react'
import api from '../api/client'
import { errorText } from '../utils/errors'
import { FEEDBACK_STATUS_LABELS, ROLE_LABELS, formatDateTime } from '../utils/format'

export default function FeedbackPanel({ projectId, versionId, canWrite = true, currentUserId, canModerate = false, isLocked = false, onChanged }) {
  const [feedbacks, setFeedbacks] = useState([])
  const [content, setContent] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [draft, setDraft] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!versionId) return
    api.get(`/projects/${projectId}/versions/${versionId}/feedbacks`)
      .then((response) => setFeedbacks(response.data))
      .catch(() => setFeedbacks([]))
  }, [projectId, versionId])

  const run = async (action, fallback) => {
    setError('')
    try {
      await action()
      onChanged?.()
    } catch (err) {
      setError(errorText(err, fallback))
    }
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!content.trim()) return
    setSubmitting(true)
    await run(async () => {
      const { data } = await api.post(`/projects/${projectId}/versions/${versionId}/feedbacks`, { content: content.trim() })
      setFeedbacks((items) => [...items, data])
      setContent('')
    }, '回饋送出失敗。')
    setSubmitting(false)
  }

  const saveEdit = () => run(async () => {
    if (!editingId || !draft.trim()) return
    const { data } = await api.put(`/projects/${projectId}/versions/${versionId}/feedbacks/${editingId}`, { content: draft.trim() })
    setFeedbacks((items) => items.map((item) => (item.feedback_id === editingId ? data : item)))
    setEditingId(null)
    setDraft('')
  }, '回饋修改失敗。')

  const deleteFeedback = (feedbackId) => run(async () => {
    await api.delete(`/projects/${projectId}/versions/${versionId}/feedbacks/${feedbackId}`)
    setFeedbacks((items) => items.filter((item) => item.feedback_id !== feedbackId))
  }, '回饋刪除失敗。')

  if (!versionId) return <p style={{ color: '#475569', fontSize: 13 }}>請先選擇版本。</p>

  let pinNumber = 0
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {error && <div style={{ color: '#b42318', background: '#fff5f5', border: '1px solid #ffc7c7', borderRadius: 6, padding: '6px 10px', fontSize: 12, marginBottom: 8 }}>{error}</div>}
      <div style={{ flex: 1, overflowY: 'auto', marginBottom: 10 }}>
        {feedbacks.length === 0 ? (
          <p style={{ color: '#475569', fontSize: 13 }}>這個版本還沒有回饋。</p>
        ) : feedbacks.map((feedback) => {
          const pinned = Boolean(feedback.coordinates)
          if (pinned) pinNumber += 1
          const done = feedback.status === 'converted'
          const canChange = !isLocked && !done && (canModerate || feedback.author_id === currentUserId)
          return (
            <div key={feedback.feedback_id} style={{ background: '#f8fafc', borderRadius: 8, padding: '10px 12px', marginBottom: 8, fontSize: 13, border: '1px solid #dbe3ef', borderLeft: `4px solid ${done ? '#22c55e' : '#f59e0b'}` }}>
              {editingId === feedback.feedback_id ? (
                <div style={{ display: 'grid', gap: 8 }}>
                  <textarea value={draft} onChange={(event) => setDraft(event.target.value)} style={textAreaStyle} />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button type="button" onClick={() => setEditingId(null)} style={ghostButton}>取消</button>
                    <button type="button" onClick={saveEdit} style={primaryButton}>儲存</button>
                  </div>
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                    {pinned && <span style={pinBadge}>{pinNumber}</span>}
                    <div style={{ color: '#172033', fontWeight: 700, lineHeight: 1.5 }}>{feedback.content}</div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', marginTop: 6 }}>
                    <span style={{ fontSize: 11, color: '#66758f' }}>
                      {feedback.author_name || `使用者 #${feedback.author_id}`}
                      {feedback.author_role ? `・${ROLE_LABELS[feedback.author_role] || feedback.author_role}` : ''}
                      {pinned ? '・模型標註' : '・一般意見'}
                      {feedback.created_at ? `・${formatDateTime(feedback.created_at)}` : ''}
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: done ? '#15803d' : '#b45309' }}>{FEEDBACK_STATUS_LABELS[feedback.status] || feedback.status}</span>
                  </div>
                  {canChange && (
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                      <button type="button" onClick={() => { setEditingId(feedback.feedback_id); setDraft(feedback.content) }} style={ghostButton}>編輯</button>
                      <button type="button" onClick={() => deleteFeedback(feedback.feedback_id)} style={{ ...ghostButton, color: '#b42318', borderColor: '#ffc7c7', background: '#fff7f7' }}>刪除</button>
                    </div>
                  )}
                </>
              )}
            </div>
          )
        })}
      </div>
      {canWrite && (
        <form onSubmit={submit} style={{ display: 'flex', gap: 6 }}>
          <input
            value={content}
            onChange={(event) => setContent(event.target.value)}
            placeholder="新增不需標註位置的一般意見…"
            disabled={!versionId || submitting}
            style={{ flex: 1, minWidth: 0, padding: '7px 10px', borderRadius: 6, border: '1px solid #d2dbe8', background: '#f8fafc', color: '#172033', fontSize: 12 }}
          />
          <button
            type="submit"
            disabled={submitting || !content.trim()}
            style={{ padding: '6px 12px', borderRadius: 6, border: 'none', background: '#2f63e6', color: '#fff', cursor: 'pointer', fontSize: 12, opacity: content.trim() ? 1 : 0.55 }}
          >
            送出
          </button>
        </form>
      )}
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
  marginTop: 1,
}

const textAreaStyle = {
  width: '100%',
  minHeight: 72,
  boxSizing: 'border-box',
  borderRadius: 6,
  border: '1px solid #d2dbe8',
  background: '#fff',
  color: '#172033',
  padding: 8,
}

const ghostButton = {
  border: '1px solid #d2dbe8',
  background: '#fff',
  color: '#324156',
  borderRadius: 6,
  padding: '5px 9px',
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
