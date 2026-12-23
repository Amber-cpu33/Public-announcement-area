// config.js — 集中管理可調參數。要調校只改這裡，勿散落各檔。
// 由 offscreen.js（STT 音訊管線）與 background.js（觸發／摘要）共用 import。

// ── STT 音訊擷取／串流（offscreen.js）──
// 送 STT 的取樣率。與 pcm-worklet.js 的 DECIMATE(3) 綁定（AudioContext 48k → 16k）；
// 兩者要一起改，勿單獨動。換供應商時若對方不吃 16k linear16，這裡與 worklet 都要動。
export const SAMPLE_RATE = 16000;

// 離線緩衝上限（包數）：300 × 128ms ≈ 38s。斷線期間音訊暫存於此，重連後補送不丟字。
export const QUEUE_MAX = 300;

export const KEEPALIVE_MS = 7000;      // WebSocket KeepAlive 間隔
export const RECONNECT_BASE_MS = 1000; // 斷線重連指數退避起始
export const RECONNECT_MAX_MS = 10000; // 斷線重連退避上限
// 重連上限次數。退避封頂 10s，20 次約 3 分鐘；再連不上多半不是暫時性網路問題，
// 停下來報錯比讓使用者盯著「重連中」空轉好（金鑰／額度錯誤另由 close code 直接判死）。
export const RECONNECT_MAX_ATTEMPTS = 20;

// ── 暫停與自動恢復（offscreen.js；方案見 docs/20261211_暫停功能方案.md）──
// 單位都是「包」（一包 128 ms，見 pcm-worklet.js）。只有外掛會自動恢復，桌面版一律手動（D-03）。
// 這幾個數字是起始值，還沒拿真實場次調過；調的時候只動這裡。
export const PAUSE_PREROLL_CHUNKS = 40;   // 暫停期間保留最近約 5 秒，恢復時先補送，開頭幾個字才不會掉
export const PAUSE_RESUME_RMS = 0.01;     // 一包的 RMS（0～1）超過這個算有聲音，約 -40 dBFS
export const PAUSE_ARM_QUIET_CHUNKS = 78; // 先連續安靜約 10 秒才開始偵測，否則邊講邊按暫停會馬上自己恢復
export const PAUSE_RESUME_WINDOW = 24;    // 偵測窗約 3 秒
export const PAUSE_RESUME_LOUD = 16;      // 窗內有約 2 秒有聲音就自動恢復

// ── STT 供應商設定（目前：Deepgram）──
// ⚠️ 這一整塊是**供應商專屬**：`STT_PROVIDER_OPTS` 的鍵名就是 Deepgram 的 query param 名，
//    不是通用概念。換供應商時整塊換掉，連同 offscreen.js 的 `sttConnect()`／`splitBySpeaker()`
//    一起改；**不要**再把個別旗標散到別的檔案讀（那正是 v1.22 收斂掉的東西）。
//    抽換點的完整清單與不變量見專案文件 ADR-002。
export const STT_PROVIDER_OPTS = {
  smart_format: true,    // 數字／日期智慧格式化
  punctuate: true,       // 標點
  interim_results: true, // 即時中間結果（供側欄 #interim 即時顯示）
  diarize: true,         // 語者分辨。⛔ 不得為省錢關閉，見 ADR-014
  // 退出 Deepgram Model Improvement Program：音訊／逐字稿不得用於訓練其模型。
  // ⛔ 不得為省錢拿掉——牌價的五折就是拿 opt-in 換來的，拿掉這行等於恢復授權訓練（ADR-021）。
  // 代價是單價翻倍（~$0.46/hr → ~$0.92/hr），這是刻意付的。
  mip_opt_out: true,
  // 收段門檻(ms)：靜音超過此值才切一段 final。Deepgram 預設 10ms 太碎；
  // 中文正式發言以句末停頓（~1s）為界。想更即時→800；講者停頓多想要長句→1200。
  // 不影響計費（按送進去的音訊秒數計，與切幾段無關）。
  endpointing: 1000,
};

// keyterm（Deepgram nova-3 的關鍵詞提示）：把「與會者名單」抽成詞送進 STT，
// 修的是同音字——「吳政中／吳政忠」「邱順健／邱順建」靠聲音分不出來，只有語言模型能挑（ADR-022）。
// 🔴 只在【建立連線那一刻】生效：nova-3 串流不能中途換 keyterm（官方只有 Flux 支援熱更新），
//    而為此主動重連會讓 Deepgram 的語者編號重編。⇒ 錄製中補的名單只到 LLM 那層，這是刻意的。
//    ⛔ 不要為此在側欄加說明文字：對中途才填的人來說，那個差別只是困擾。
// ⚠️ 2026-09-09 起【只吃名單，不吃特別指示】：指示是給 LLM 的散文，依分隔符切出來的是
//    「第四場次「灰色地帶威脅與因應」由英國駐台辦事處政治署長何泰曦（Natasha」這種長片段，
//    對同音字一點幫助都沒有，卻吃掉七成 token，實測因此撞上 500 token 上限（ADR-022 補記）。
const KEYTERM_TOKEN_BUDGET = 400; // 官方上限 500 token／次，留兩成餘裕給估算誤差
// 🔴 Deepgram 是用【該語言的 tokenizer】數 token，不是數字元：中文字在英文模型上走 byte-level
//    fallback，一個字要 3～4 個 token——同一份名單在 zh-TW 下沒事、在 en 下直接超限。
//    2026-09-09 實測的天花板（一路加 3 字中文名到握手被回 400 為止）：
//      en 135 字／multi 228 字／zh-TW・ja・ko ≥1200 字（加到 400 個詞都沒摸到頂）
//      拉丁字元：en 每字元約 0.46、multi 0.50、zh-TW 0.77 token
//    ⛔ 這些是估計值不是保證，故仍要有「握手失敗就退掉 keyterm 重連」那條退場路徑（offscreen.js）。
const KEYTERM_TOKEN_COST = {
  en: { cjk: 4, other: 0.6 },
  multi: { cjk: 2.4, other: 0.6 },
  default: { cjk: 0.5, other: 0.9 },
};
// CJK 統一漢字＋部首補充＋相容漢字＋全形標點；其餘（拉丁、數字、半形符號）都算 other。
const KEYTERM_CJK_RE = /[\u2e80-\u9fff\uf900-\ufaff\uff01-\uff60]/;
// 單獨成詞的職稱：本來就不會聽錯，占預算而已。⚠️ 只比對【整條相等】，「臺北榮總院長陳威明」照留。
const KEYTERM_TITLES = ['主席', '委員', '列席', '總統', '部長', '次長', '署長', '司長', '局長', '處長',
  '院長', '主任', '董事長', '總經理', '執行長', '教授', '資政'];

// 名單列（一列＝一位與會者，姓名格＋職稱格）。🔴 **姓名格是 keyterm 的唯一來源**，職稱格只給 LLM。
// ⛔ 這裡不做任何切詞、不猜姓名邊界——那正是這個結構取代掉的東西（使用者裁示 2026-09-09：
//    「正則表達式永遠會碰到例外」）。姓名格可以是「Natasha Harrington」這種含空白的全名，
//    ⛔ 不可拆成兩個詞，整格就是一個 keyterm。
export function ltRosterRows(rows) {
  return (rows || [])
    .map((r) => ({ name: String(r?.name || '').trim(), title: String(r?.title || '').trim() }))
    .filter((r) => r.name || r.title); // 兩格都空的列是還沒填，不是錯
}

// 送 LLM／匯出／DB 的名單字串。⚠️ 形狀刻意與舊的自由文字一致（每列「職稱 姓名」），
// 好讓 prompts.js 的 RULES_ROSTER、export_txt.js 與 DB schema 一行都不用改。
export function ltRosterRowsToText(rows) {
  // ⚠️ 用 filter 接起來而非樣板字串：只有職稱那一列（姓名格空）會拖一個尾隨空白進 prompt。
  return ltRosterRows(rows).map((r) => [r.title, r.name].filter(Boolean).join(' ')).join('\n');
}

// 🔴 兩格都是選填，⛔ 不做必填檢查（使用者裁示 2026-09-09）：只寫「主席」而不知道是誰，
//    是真實會發生的填法，那一列對 LLM 認人仍然有用（進 roster 文字），只是沒有 keyterm 可送。
//    ⛔ 不要因為「姓名是 keyterm 的唯一來源」就把只有職稱的列判成錯誤或擋下開錄。
export function ltBuildKeyterms(rows) {
  const out = [];
  for (const { name } of ltRosterRows(rows)) {
    // 姓名格填成單獨的職稱（「主席」）照樣擋掉：那是填錯格，不是人名。
    if (!name || KEYTERM_TITLES.includes(name) || out.includes(name)) continue;
    out.push(name);
  }
  return out;
}

// 估計這份詞表在該語言下要花多少 token。每詞先算 1（詞之間的分隔本身也占），再逐字元累加。
export function ltKeytermTokens(terms, language) {
  const cost = KEYTERM_TOKEN_COST[language] || KEYTERM_TOKEN_COST.default;
  let n = 0;
  for (const t of terms) {
    n += 1;
    for (const ch of t) n += KEYTERM_CJK_RE.test(ch) ? cost.cjk : cost.other;
  }
  return Math.ceil(n);
}

// 開錄前的粗篩：超限時 Deepgram 是在【WS 握手】階段回 HTTP 400，而瀏覽器只拿得到 code 1006、
// 看起來與一般斷線無異（見 offscreen.js 的 onDrop）——所以寧可在這裡先擋下並要使用者改短，
// 不要讓它靜默失敗成「重連中」轉到天荒地老。
export function ltKeytermCheck(rows, language) {
  const terms = ltBuildKeyterms(rows);
  const tokens = ltKeytermTokens(terms, language);
  return { terms, tokens, budget: KEYTERM_TOKEN_BUDGET, over: tokens > KEYTERM_TOKEN_BUDGET };
}

// STT 預設（options 頁／側欄未設定時的 fallback）。名稱刻意帶 STT_ 前綴，與下方 Gemini 的模型區隔。
// ⚠️ 語言代碼也是供應商方言（`zh-TW`／`multi` 是 Deepgram 的寫法）。
export const STT_DEFAULT_LANGUAGE = 'zh-TW';

// 語言下拉的選項與顯示名稱。側欄的 <select> 由 sidepanel.js 依這份表產生，匯出的
// 「辨識語言：」也讀它——⛔ 不要把選項寫回 sidepanel.html，否則背景自動存檔（沒有 DOM 可查）
// 與側欄手動匯出會顯示不同的語言名稱。台語無選項是因為 Deepgram 沒有，見 ADR-002。
export const STT_LANGUAGE_OPTS = {
  'zh-TW': '繁體中文（zh-TW）',
  multi: '多語混講（multi）',
  en: '英文（en）',
  ja: '日文（ja）',
  ko: '韓文（ko）',
};
export const STT_DEFAULT_MODEL = 'nova-3';

// 只用於面向使用者的文案（錯誤訊息）。選項頁的標題與申請連結另在 options.html 內。
export const STT_PROVIDER_LABEL = 'Deepgram';

// 金鑰的 storage key 於 v1.22 由 `deepgramKey` 改名 `sttKey`——供應商名不該長在設定鍵上。
// 舊安裝的值在此就地搬家，同事不必重貼；搬完刪掉舊鍵，避免兩處並存後改了一邊沒改另一邊。
// ⚠️ background.js 與 options.js 都會呼叫，故放在共用的 config.js，別各抄一份。
export async function ltMigrateSttKey() {
  const c = await chrome.storage.local.get(['sttKey', 'deepgramKey']);
  if (!c.deepgramKey) return;
  if (!c.sttKey) await chrome.storage.local.set({ sttKey: c.deepgramKey });
  await chrome.storage.local.remove('deepgramKey');
}

// ── 摘要 LLM（background.js）──
// 換模型只改這裡。URL 由模型名組出，不要在別處再寫一份 endpoint。
// ⚠️ 只管自助軌；共用軌的模型由 llm-proxy 決定（Vertex 看 CALLER_CONFIG、Claude 看 ANTHROPIC_MODEL，兩邊要一起換）。
// 🔴 一律串流（SSE）：單次回傳在模型 thinking 期間連線上零位元組，約 2 分鐘就被中間層切斷
// （會議助理 2026-09-29 實測）。解析在 background.js readLlmStream，兩軌共用。
export const GEMINI_MODEL = 'gemini-3.8-flash';
export const GEMINI_URL =
  `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:streamGenerateContent?alt=sse`;

// 自助軌的 host permission。⚠️ 於 CWS 上架準備時由 `host_permissions` 移到
// `optional_host_permissions`：共用軌是預設路徑，多數人一次都不會打這個 host，卻要在安裝時
// 被要求「讀取您在 generativelanguage.googleapis.com 上的資料」。改成填了金鑰按存檔才請求。
// ⛔ 這個樣式與 manifest.json 的那一條必須一致，對不上會變成「權限永遠請求不到」。
export const GEMINI_HOST_PATTERN = 'https://generativelanguage.googleapis.com/*';

// ── 自助軌的另一家：Claude（使用者自填 Anthropic 金鑰，1.69）──
// 只開 Sonnet：Haiku 2026-11-27 實測品質落差明顯。退軌規則與 Gemini 自助軌相同（失敗就退共用軌）。
// 🔴 瀏覽器直連一定要帶 `anthropic-dangerous-direct-browser-access: true`，否則有 Origin 的請求會被拒。
// ⛔ host 樣式與 manifest.json 的 optional_host_permissions 必須一致。
export const CLAUDE_MODEL = 'claude-sonnet-5-5';
export const CLAUDE_URL = 'https://api.anthropic.com/v1/messages';
export const CLAUDE_API_VERSION = '2026-10-21';
export const CLAUDE_HOST_PATTERN = 'https://api.anthropic.com/*';
// Sonnet 比 Gemini 慢：實測全場摘要單段最長 144 秒（Gemini 12～35 秒），沿用 180 秒會在長場次逾時、
// 被當失敗退到共用軌。逾時算的是整條串流的總時間，不是閒置時間。
export const CLAUDE_TIMEOUT_MS = 300000;

// ── 自助軌的第三家：OpenAI（使用者自填 OpenAI 金鑰，1.70）──
// 選 terra：單價是 gpt-6.2-sol 的一半（每錄音小時約 NT$10，Gemini 共用軌約 15.8），2026-12-02 回歸 8 模式都可用；
// ⛔ 不用 luna：便宜 10 倍，但公投、拜會談參、速報單漏整段發言、寫寬部方承諾、問答顛倒，判不可用。
// 只開到 luna 的金鑰打 terra 會回 403／404 model_not_found，照自助軌規則退共用軌（品質比 luna 好）。
// 逾時沿用 GEMINI_TIMEOUT_MS（實測全場摘要單段都在 90 秒內）。⛔ host 樣式與 manifest.json 的 optional_host_permissions 必須一致。
export const OPENAI_MODEL = 'gpt-6.1-terra';
export const OPENAI_URL = 'https://api.openai.com/v1/responses';
export const OPENAI_HOST_PATTERN = 'https://api.openai.com/*';

// ── 共用軌：llm-proxy（Cloud Run 薄代理，ADR-017）──
// 自助軌＝使用者自填的金鑰（上面三家）；共用軌＝後端代持憑證的薄代理，給不會申請金鑰的同仁。
// 1.71 起共用軌先打 Claude（`LLM_PROXY_CLAUDE_PATH`，後端代持 Anthropic 金鑰），這次摘要出不來
// 才退 Vertex Gemini（`LLM_PROXY_PATH`），判準同自助軌退共用軌。
// ⛔ 同一家的 body 兩軌一模一樣：Vertex 那條代理原樣轉發；Claude 那條代理只留白名單內的欄位、
// 模型與輸出上限由後端蓋掉，故串流解析各家只有一份。
// ⛔ project／region／模型一律由後端環境變數決定，不得放進請求：那等於讓拿到 secret 的人
// 指使代理去打任意專案的任意模型。
// 舊的 `/v1/vertex/generate`（單次回傳）後端仍保留，給還沒升級的舊版用，⛔ 新版不要再打。
export const LLM_PROXY_PATH = '/v1/vertex/stream';
export const LLM_PROXY_CLAUDE_PATH = '/v1/anthropic/stream';
// 退到 Vertex 的那些請求帶這個 header（值固定 `claude`），代理寫進 log，才分得出
// 「舊版本來就打 Vertex」和「新版 Claude 沒出來退過來的」。
export const LLM_PROXY_FALLBACK_HEADER = 'X-Caller-Fallback';
// ⛔ 是 `X-Caller-Secret`，不是 `X-Proxy-Secret`（專案文件曾誤寫，照那個寫會直接吃 401）。
export const LLM_PROXY_SECRET_HEADER = 'X-Caller-Secret';
// 用途標籤＝摘要模式代號（`hearing`、`userdef`…），只在每份全場摘要的第一段帶一次：代理只把它寫進 log 行尾，
// 統計範本選用率（使用者裁示 2026-11-25，片段／順稿不帶）。只送共用軌；值只用英數與 `:`，代理端遇到字元集以外的值一律記成 `?`。
export const LLM_PROXY_TAG_HEADER = 'X-Caller-Tag';

// 代理網址由使用者填，manifest 列不出固定值，故走 `optional_host_permissions` ＋存檔時
// 動態請求（D-3）。⛔ 這個樣式與 manifest.json 的那一條必須一致，對不上會變成「權限永遠
// 請求不到」——Chrome 只允許請求 manifest 已宣告過的樣式。日後代理若搬到自訂網域（不是
// `*.run.app`），兩邊都要加，否則同事只會看到共用軌連不上。
export const LLM_PROXY_HOST_PATTERN = 'https://*.run.app/*';

// 由代理網址算出要請求的 host permission。填錯（非 https、非 run.app）回 null，讓呼叫端
// 給看得懂的錯誤，而不是送一個 Chrome 會當場拒絕的 request。
export function ltProxyOriginPattern(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !u.hostname.endsWith('.run.app')) return null;
    return `${u.origin}/*`;
  } catch {
    return null;
  }
}

// Gemini 暫時性錯誤（503 過載、500、網路中斷）的重試。實測 2026-07-22 研討會場：收尾摘要與
// 全場摘要在數秒內連吃兩發 503 UNAVAILABLE（"high demand"），整場零產出——而這類錯誤通常
// 等幾秒就好，正是重試會救回來的那種。429／403（配額／金鑰）不走這條，那些重試也不會好。
// 退避 2s→4s→8s，最壞情況多等 14 秒；結束流程只跑這一次，值得。
export const GEMINI_RETRY_MAX = 3;
export const GEMINI_RETRY_BASE_MS = 2000;

// 全場摘要分段送的段長（逐字稿字元數）。實測 2026-07-23，1 小時 49 分的經濟委員會（2.7 萬字）
// 一次送進去，最後 20 分鐘、兩位委員的質詢【整段從摘要裡消失】——Gemini 沒報錯、沒截斷，就是
// 不寫；同一份切成兩半各送一次就全回來了。一小時的會議算短的，2～3 小時只會更嚴重，故改成
// 超過門檻就自動切段、逐段摘要再接起來。
// 這是【目標長度、不是硬切點】：真正的刀口落在超過目標後的第一個主席交棒行（見 background.js
// splitForFinal）。按字元數硬切會切在委員質詢的句子中間，該段開頭沒有點名證據，摘要就退回
// 「語者N」、答覆還會自成一則——段長調大調小都救不了，對齊交棒才是關鍵。
// 30000 約當 1 小時逐字稿：1 小時 49 分的場次切 2 段，3 小時約 4～5 段。
export const FINAL_CHUNK_CHARS = 30000;

// 單次 Gemini 請求的逾時。fetch 預設不會逾時，連線卡住就永遠不 settle——結束流程會整個
// 停在那裡（SW 隨後被回收，側欄的 lt-stop 回應永遠等不到）。逾時後當暫時性錯誤退避重試。
// 180 秒是抓長場次全場摘要單段（約 3 萬字輸入）的上限，正常回應約 20～60 秒。
export const GEMINI_TIMEOUT_MS = 180000;

// 背景長工作（結束後的收尾＋全場摘要）期間的 service worker 續命間隔。
// MV3 的 SW 閒置約 30 秒就被回收；週期性呼叫任一 extension API 會重置閒置計時器。
// 20 秒留安全邊際。⚠️ 這只是續命，不保證不被回收——收尾流程本身仍須設計成中斷可補做。
export const SW_KEEPALIVE_MS = 20000;

// 按「結束」時，等進行中的自動摘要收工的上限。超過就放棄等、直接做收尾摘要——
// 寧可尾段被重做一次，也不要讓使用者卡在「收尾中…」動不了。
export const STOP_WAIT_IDLE_MS = 20000;

// ── 啟動（background.js）──
// 兩段式啟動的待命時間窗：第一次點圖示只待命，這段時間內再點一次才真的開始擷取。
// 誤觸一次的代價是白花 Deepgram 額度＋多一場垃圾 session，值得多一次點擊換掉。
// 太短會逼使用者重點，太長等於沒防護；30 秒約是「看到側欄跳出待命提示、確認分頁沒選錯」的時間。
export const ARM_WINDOW_MS = 30000;

// 閒置自動停止：超過這麼久沒有辨識出任何語音就自動結束本場並關閉擷取。
// 動機：tabCapture 不做靜音偵測，靜音也是一連串零值樣本照送 Deepgram，按音訊秒數計費——
// 開著忘了關的靜音分頁會一直燒錢。以「有沒有 final 逐字稿」判斷閒置（靜音時 Deepgram 不回段），
// 不碰音訊時鐘（避免動到 totalSentSamples 推算的時間戳）。10 分鐘＝好記，且長到直播開場前的
// 等待、中場休息不會被誤停。靠 chrome.alarms 檢查（SW 在靜音時會被回收，setInterval 會死）。
export const IDLE_STOP_MS = 10 * 60 * 1000;

// ── 自動摘要觸發（background.js）──
// ⛔ 舊的「換語者＋停頓」觸發已於 2026-07-22 移除（ADR-010）：實測三場 log，語者標籤
//    在三種場景全都失準——質詢一來一往每 20 秒就換（過度觸發）、單人研討會 21 分鐘從頭到尾
//    只有語者0（永不觸發）、院會真正交棒時 ID 還晚 17 秒才變（切點永遠偏移）。
//    改為「累積時長觸發 → 由 LLM 從逐字稿文字判斷章節邊界」，語者標籤只供 LLM 參考。

// ⚠️ 觸發節奏（批次長度、單片最短時長）**不在這裡**——兩個模式的需求差很多（議事要跟上
//    委員輪替、研討會可以慢慢來），故把數值放進 prompts.js 的 `LT_MODES`，與各模式的
//    全場摘要 prompt 檔擺在一起，避免「模式在這、節奏在那」兩邊對不上。選項頁可覆寫。

// ── 近幾次更新提示（1.70）──
// 更新後第一次開側欄（桌面版：第一次開程式）列一次，按「知道了」記下版號（全新安裝不跳）。
// 桌面版由 desktop/build.py 抽成 RECENT_UPDATES，⚠️ 寫法維持「一行一個值」的物件陣列，build.py 才抽得到。
// 寫給同仁看、要短；兩邊顯示同一份，只有一邊有的功能就寫明「瀏覽器版」「桌面版」。
// 每次跳版號在最前面加一筆、最後一筆刪掉，維持三版。
export const LT_RECENT_UPDATES = [
  { version: '1.74', items: [
    'Claude 暫時用不了而改用 Gemini 時，只影響當場；下一場開始會重新先試 Claude，不必重開程式。',
  ] },
  { version: '1.73', items: [
    '錄製中多了「暫停」鈕：暫停期間不轉錄，也不會因為 10 分鐘沒聲音被自動結束。瀏覽器版在分頁再有聲音時會自動恢復；桌面版要自己按「繼續」。',
    '桌面版錄製中改成三欄（逐字稿、摘要、名單與特別指示）。',
  ] },
  { version: '1.72', items: [
    '桌面版「設定」可另填自己的 Claude 或 OpenAI 金鑰（進階、選填，費用自付），用法同瀏覽器版；沒填的人不受影響。',
    '桌面版語音辨識斷線重連後，狀態列不再殘留舊訊息。',
  ] },
];
