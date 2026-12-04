// 後端以 UTC 儲存時間，但回傳的字串沒有時區標記（例如 2026-12-01T11:03:41）。
// 瀏覽器會把這種字串當成本地時間，台灣使用者就會看到少 8 小時的時間，所以這裡統一補上 UTC。
const HAS_TIMEZONE = /([zZ]|[+-]\d{2}:?\d{2})$/

export function parseServerDate(value) {
  if (!value) return null
  if (value instanceof Date) return value
  const text = String(value).trim().replace(' ', 'T')
  const date = new Date(HAS_TIMEZONE.test(text) ? text : `${text}Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

const DATE_TIME = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const DATE_ONLY = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export function formatDateTime(value, fallback = '未記錄') {
  const date = parseServerDate(value)
  return date ? DATE_TIME.format(date) : fallback
}

export function formatDateOnly(value, fallback = '未記錄') {
  const date = parseServerDate(value)
  return date ? DATE_ONLY.format(date) : fallback
}

export function formatRelative(value) {
  const date = parseServerDate(value)
  if (!date) return '未記錄'
  const minutes = Math.round((Date.now() - date.getTime()) / 60000)
  if (minutes < 1) return '剛剛'
  if (minutes < 60) return `${minutes} 分鐘前`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} 小時前`
  const days = Math.round(hours / 24)
  if (days < 8) return `${days} 天前`
  return formatDateOnly(date)
}

export function serverTime(value) {
  return parseServerDate(value)?.getTime() || 0
}

export const ROLE_LABELS = { admin: '管理員', doctor: '醫師', engineer: '工程師', vendor: '廠商' }
export const ACCESS_LABELS = { admin: '專案管理', edit: '可編輯', read_only: '唯讀' }
export const VERSION_STATUS_LABELS = { draft: '待簽核', locked: '已簽核鎖定', uploading: '處理中' }
export const FEEDBACK_STATUS_LABELS = { submitted: '待處理', converted: '已在新版處理' }

const EVENT_LABELS = {
  'project.created': '建立專案',
  'file.upload_started': '開始上傳模型',
  'file.uploaded': '模型上傳完成',
  'file.signed_off': '版本簽核',
  'comment.created': '新增回饋',
  'feedback.created': '新增回饋',
  'file.report_uploaded': '上傳文件',
  'feedback.addressed': '回饋已在新版處理',
  'member.added': '加入成員',
  'member.updated': '調整成員權限',
  'member.removed': '移除成員',
  'report.uploaded': '上傳文件',
}

const SOURCE_LABELS = { model_versions: '3D 模型', project_files: '專案檔案', reports: '報告文件', comments: '留言', feedbacks: '醫師回饋' }
const ITEM_STATUS_LABELS = { ...VERSION_STATUS_LABELS, submitted: '待處理', converted: '已處理', resolved: '已解決', open: '未解決', active: '使用中', signed_off: '已簽核', archived: '已封存' }

export function sourceLabel(source) {
  return SOURCE_LABELS[source] || '檔案'
}

export function itemStatusLabel(status) {
  return ITEM_STATUS_LABELS[status] || status || '未設定'
}

export function eventLabel(type) {
  return EVENT_LABELS[type] || '系統事件'
}
