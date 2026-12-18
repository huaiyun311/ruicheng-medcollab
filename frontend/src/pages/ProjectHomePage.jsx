import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import useAuthStore from '../store/authStore'
import '../styles/project-home.css'

const REPO = 'https://github.com/huaiyun311/ruicheng-medcollab'
const IMG = '/images/project/'

const PAINS = [
  { title: '版本靠檔名', text: '工程師用 LINE 傳 STL 與截圖，靠檔名註記版本，新舊檔混在聊天裡。' },
  { title: '意見對不到位置', text: '醫師的文字意見很難對應到模型上的具體位置，來回確認造成延遲。' },
  { title: '確認只剩已讀', text: '確認靠口頭或 LINE 回覆，沒有正式簽核與操作紀錄；送審時回頭翻聊天紀錄要再花 3–5 小時。' },
]

const STEPS = [
  { n: '1', title: '工程師上傳版本', text: '選材料、父版本，寫修改說明。檔案分塊上傳，伺服器以 SHA-256 與網格檢查驗證後才建立版本。' },
  { n: '2', title: '醫師在模型上標註', text: '直接點在 3D 模型的位置上留言，意見編號與清單對應，並記錄提出者與時間。' },
  { n: '3', title: '新版回應意見', text: '上傳新版時勾選這一版回應了哪些意見，版本與意見的關聯會保留下來。' },
  { n: '4', title: '簽核並鎖版', text: '簽核需再輸入密碼，記錄簽核人、時間與理由；鎖定後不能再新增或修改意見。' },
]

const FEATURES = [
  { title: '專案與成員權限', text: '管理員、醫師、工程師、廠商四種角色；廠商只看得到受邀專案，且唯讀。' },
  { title: '3D 版本管理', text: '版本清單、父子關係、材料與體積；網格有破洞時會提醒體積與成本僅供參考。' },
  { title: '溯源圖', text: '從 v1 到最新版的演進，以及每一版回應了哪些意見，點節點可看簽核資訊與檔案雜湊。' },
  { title: '稽核紀錄', text: '上傳、意見、簽核、成員異動都寫入操作紀錄，時間以 UTC 記錄。' },
  { title: '成本與 BOM 參考', text: '依材料密度與模型體積估算材料成本，並顯示各版本的 BOM 脈絡。' },
  { title: '手機可用', text: '390 px 寬度下，工具列不重疊，專案列表改成卡片。' },
]

const SHOTS = [
  { src: 'annot_v1.jpg', title: '在模型上定點標註', text: '醫師在 v1 上的兩則意見；模型上的編號和右側清單對應。' },
  { src: 'upload_form.jpg', title: '上傳新版並回應意見', text: '勾選這一版處理了哪些意見，右側檢查表即時顯示表單是否完整。' },
  { src: 'locked_v3.jpg', title: '簽核後鎖版', text: '顯示簽核人、時間與理由；標註工具與意見輸入框消失。' },
  { src: 'trace.jpg', title: '溯源圖', text: 'v1 → v2 → v3 與每一版回應的意見。' },
]

export default function ProjectHomePage() {
  const { token } = useAuthStore()

  useEffect(() => {
    document.title = '睿程醫材 3D 協作平台'
  }, [])

  const enter = token
    ? <Link className="ph-btn ph-btn--primary" to="/projects">進入專案</Link>
    : <Link className="ph-btn ph-btn--primary" to="/login">登入看示範</Link>

  return (
    <div className="ph">
      <header className="ph-nav">
        <a className="ph-brand" href="#top"><span className="ph-brand__mark">睿</span>睿程醫材 3D 協作平台</a>
        <nav>
          <a href="#flow">運作流程</a>
          <a href="#features">功能</a>
          <a href="#screens">畫面</a>
          <a href="#about">關於本專案</a>
          <Link className="ph-nav__login" to={token ? '/projects' : '/login'}>{token ? '進入專案' : '登入'}</Link>
        </nav>
      </header>

      <main id="top">
        <section className="ph-hero">
          <div className="ph-hero__text">
            <p className="ph-kicker">與睿程生醫合作的課程專案</p>
            <h1>把 3D 模型、醫師意見與確認紀錄，從 LINE 搬到同一個平台</h1>
            <p className="ph-lead">
              骨科醫材團隊原本用 LINE 傳模型、收意見。這個平台把「給模型 → 收意見 → 修改 → 確認」
              集中在網頁上，每一版都留得下來，送審時能完整回溯設計歷程。
            </p>
            <div className="ph-actions">
              {enter}
              <a className="ph-btn" href="#flow">看運作流程</a>
            </div>
            <p className="ph-note">全部使用合成示範資料（示範 STL、測試帳號），沒有病患資料或企業未公開設計。</p>
          </div>
          <img className="ph-hero__img" src={IMG + 'annot_v1.jpg'} alt="醫師在 3D 模型上定點標註意見的畫面" />
        </section>

        <section className="ph-section ph-pains" aria-labelledby="pain">
          <h2 id="pain">現在的做法，卡在哪裡</h2>
          <p className="ph-sub">來自對睿程生醫負責人的訪談（2026/10/14）。</p>
          <div className="ph-grid ph-grid--3">
            {PAINS.map((item) => (
              <article key={item.title} className="ph-card">
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
          <p className="ph-sub ph-sub--after">我們不取代 LINE 聊天，只把檔案、意見和確認移到平台。</p>
        </section>

        <section className="ph-section" id="flow" aria-labelledby="flow-title">
          <h2 id="flow-title">一次修改，怎麼走完</h2>
          <ol className="ph-steps">
            {STEPS.map((step) => (
              <li key={step.n}>
                <span className="ph-steps__n">{step.n}</span>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="ph-section ph-section--tint" id="features" aria-labelledby="feat">
          <h2 id="feat">已完成的功能</h2>
          <div className="ph-grid ph-grid--3">
            {FEATURES.map((item) => (
              <article key={item.title} className="ph-card">
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="ph-section" id="screens" aria-labelledby="shots">
          <h2 id="shots">實際畫面</h2>
          <div className="ph-grid ph-grid--2">
            {SHOTS.map((shot) => (
              <figure key={shot.src} className="ph-shot">
                <img src={IMG + shot.src} alt={shot.title} loading="lazy" />
                <figcaption><strong>{shot.title}</strong>{shot.text}</figcaption>
              </figure>
            ))}
            <figure className="ph-shot ph-shot--mobile">
              <img src={IMG + 'mobile.jpg'} alt="手機寬度下的檢視與廠商專案列表" loading="lazy" />
              <figcaption><strong>手機寬度</strong>左：醫師檢視已鎖定的版本。右：廠商只看得到受邀的專案，列表改為卡片。</figcaption>
            </figure>
          </div>
        </section>

        <section className="ph-section ph-section--tint" aria-labelledby="demo">
          <h2 id="demo">想試試看</h2>
          <p className="ph-sub">
            示範站上有 3 個合成專案（下顎骨重建鈦板、脛骨截骨導板、顱骨修補網板）。
            測試帳號分成醫師、工程師、廠商、管理員四種角色，帳號與密碼請向組員索取。
          </p>
          <div className="ph-actions ph-actions--center">{enter}</div>
        </section>

        <section className="ph-section ph-about" id="about" aria-labelledby="about-title">
          <h2 id="about-title">關於本專案</h2>
          <p>
            國立臺灣大學「Web APP 開發」期末專題，第 B 組，合作單位為睿程生醫。
            組員：杜柏寬（PM）、周緯倫（前端）、顧懷允（後端）、周世倫（QA/QC）。
          </p>
          <p>
            技術：React、Three.js、FastAPI、MySQL、MinIO、Redis。
            原始碼：<a href={REPO} target="_blank" rel="noreferrer">GitHub</a>。
          </p>
        </section>
      </main>

      <footer className="ph-footer">睿程醫材 3D 協作平台 · 課程專案示範站 · 內容皆為合成資料</footer>
    </div>
  )
}
