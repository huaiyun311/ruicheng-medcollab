// 後端錯誤訊息是英文；畫面上一律顯示中文。
const MESSAGES = {
  'Incorrect email or password': 'Email 或密碼錯誤。',
  'Vendors cannot create projects': '廠商帳號不能建立專案。',
  'Password confirmation failed': '確認密碼錯誤，請重新輸入。',
  'Version already locked': '這個版本已經簽核鎖定。',
  'Uploading versions cannot be signed off': '模型還在處理中，處理完成後才能簽核。',
  'Sign-off reason is required': '請填寫簽核理由。',
  'Only doctors or system admins can sign off versions': '只有醫師或管理員可以簽核。',
  'Only doctors or system admins can create model feedback': '只有醫師或管理員可以新增回饋。',
  'Feedback on a locked version cannot be changed': '這個版本已簽核鎖定，回饋不能再修改或刪除。',
  'Addressed feedback cannot be changed': '這則回饋已在新版本處理，不能再修改或刪除。',
  'Cannot edit this feedback': '你沒有權限修改這則回饋。',
  'Cannot delete this feedback': '你沒有權限刪除這則回饋。',
  'No access to this project': '你沒有這個專案的存取權限。',
  'Insufficient project access level': '你的專案權限不足以執行這個操作。',
  'Material not found or inactive': '找不到這個材料，或材料已停用。',
  'Version not found': '找不到這個版本。',
  'Project not found': '找不到這個專案。',
  'Version file is not ready': '模型檔案還沒處理完成。',
  'Chunk MD5 mismatch': '檔案分塊在傳輸中損毀，請重新上傳。',
  'Chunk index out of range': '檔案分塊編號錯誤，請重新上傳。',
  'Upload job not found': '找不到這次上傳的處理工作。',
  'Feedback target not found in this project': '找不到要連結的回饋。',
  'Email already exists': '這個 Email 已經被使用。',
  'Admin only': '只有系統管理員可以執行。',
}

export function errorText(error, fallback = '操作失敗，請稍後再試。') {
  const detail = error?.response?.data?.detail
  if (typeof detail === 'string') {
    if (MESSAGES[detail]) return MESSAGES[detail]
    if (detail.startsWith('Chunk count mismatch')) return '檔案分塊不完整，請重新上傳。'
    return fallback
  }
  if (Array.isArray(detail)) return '輸入資料格式不正確，請檢查後再送出。'
  if (!error?.response) return '無法連線到伺服器，請確認系統是否啟動。'
  return fallback
}
