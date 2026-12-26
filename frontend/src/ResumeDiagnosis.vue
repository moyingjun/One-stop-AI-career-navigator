<script setup>
import { ref, computed, nextTick, onMounted, onUnmounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { FileText, ArrowLeft, Paperclip, Sparkles, Bot, Loader2, ScanLine, Target, Briefcase, ListChecks, BookOpen, PenTool } from 'lucide-vue-next'
import { marked } from 'marked'
import { parseFile } from '@/utils/ocrHelper.js'
import { ACCEPTED_EXTENSIONS, validateFile } from '@/utils/fileConstants.js'
import { showToast, resolveLoader } from '@/utils/uiFallbacks'
import CyberRadarChart from '@/components/CyberRadarChart.vue'
import FeaturePageShell from '@/components/FeaturePageShell.vue'
import ActionDock from '@/components/ActionDock.vue'
import SidebarEducationPlaceholder from '@/components/SidebarEducationPlaceholder.vue'
import GlobalProviderSwitcher from '@/components/GlobalProviderSwitcher.vue'
import TTSButton from '@/components/TTSButton.vue'
import { getAuthHeaders } from '@/services/authService.js'
import { upsertSession, generateSessionId, loadRecordById } from '@/services/historyClient.js'
import { useUserStore } from '@/stores/userStore'
import { useLlmProviderStore } from '@/stores/llmProviderStore'
const userStore = useUserStore()
const llmProviderStore = useLlmProviderStore()

const isLocalDev = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
const API_BASE_URL = isLocalDev ? 'http://127.0.0.1:8000/api' : '/api'

const router = useRouter()
const route = useRoute()

const isRestoring = ref(false)

// 当前诊断会话 ID（用于 session upsert 幂等保存）
const currentSessionId = ref(generateSessionId('resume'))

const resumeText = ref('')
const jdText = ref('')
const targetRole = ref('')
const diagnosisResult = ref('')
const displayedResult = ref('')
const isDiagnosing = ref(false)
const isComplete = ref(false)
const error = ref('')
const uploadedFileName = ref('')
const isDragging = ref(false)
const dropZoneActive = ref(false)
const isParsing = ref(false)
const isScanPdfDetected = ref(false)

const DIAGNOSIS_LABELS = ['keywordMatch', 'experienceQuality', 'dataDriven', 'skillCompleteness', 'layoutLogic', 'coreCompetitiveness']
const DIAGNOSIS_LABEL_CN = ['关键词匹配', '经历含金量', '数据化程度', '技能完整性', '逻辑排版', '核心竞争力']

const diagnosisScores = ref({})
const cyberRadarChartData = computed(() => ({
  indicators: DIAGNOSIS_LABEL_CN.map(name => ({ name, max: 100 })),
  values: DIAGNOSIS_LABELS.map(key => diagnosisScores.value[key])
}))

// 简历字符数（用于扫描仪面板的实时计数显示，不影响业务逻辑）
const resumeCharCount = computed(() => (resumeText.value || '').length)
const jdCharCount = computed(() => (jdText.value || '').length)

// 表单完整度（仅 UI 提示用）：简历必填、目标岗位 + JD 加分
const formReadiness = computed(() => {
  let score = 0
  if ((resumeText.value || '').trim().length >= 20) score += 60
  if ((targetRole.value || '').trim()) score += 20
  if ((jdText.value || '').trim().length >= 30) score += 20
  return Math.min(100, score)
})

// 预解析 StreamingLoader（缺失时降级到内联实现）—— 不在本文件内重复实现降级（Requirement 8.8）
const StreamingLoaderComp = ref(null)
resolveLoader().then(c => { StreamingLoaderComp.value = c })

const extractScoresFromResult = (text) => {
  try {
    const jsonMatch = text.match(/```json\s*([\s\S]*?)\s*```/)
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[1])
      const required = ['keywordMatch', 'experienceQuality', 'dataDriven', 'skillCompleteness', 'layoutLogic', 'coreCompetitiveness']
      if (required.every(k => k in parsed)) {
        return parsed
      }
    }
  } catch {}
  return null
}

const resultContainer = ref(null)

const scrollToBottom = () => {
  nextTick(() => {
    if (resultContainer.value) {
      resultContainer.value.scrollTop = resultContainer.value.scrollHeight
    }
  })
}

const handleFileDrop = (event) => {
  isDragging.value = false
  dropZoneActive.value = false
  const files = event.dataTransfer.files
  if (files.length > 0) processFile(files[0])
}

const handleFileSelect = (event) => {
  const files = event.target.files
  if (files.length > 0) processFile(files[0])
}

const processFile = async (file) => {
  const validation = validateFile(file)
  if (!validation.valid) {
    showToast(validation.error, { type: 'error' })
    return
  }

  uploadedFileName.value = file.name
  isParsing.value = true
  isScanPdfDetected.value = false

  try {
    const text = await parseFile(file, {
      onScanDetected: () => { isScanPdfDetected.value = true }
    })

    if (!text.trim()) {
      showToast('文件内容为空或未识别到文字，请检查后重试', { type: 'error' })
      return
    }

    resumeText.value = text
    if (file.type.startsWith('image/')) {
      localStorage.setItem('resume_text', text.trim())
    }
  } catch (e) {
    showToast(e.message || '文件解析失败，请重试', { type: 'error' })
  } finally {
    isParsing.value = false
    isScanPdfDetected.value = false
  }
}

const startDiagnosis = async () => {
  if (!resumeText.value.trim()) {
    showToast('请先粘贴简历内容或上传简历文件', { type: 'error' })
    return
  }

  isDiagnosing.value = true
  isComplete.value = false
  diagnosisResult.value = ''
  displayedResult.value = ''
  error.value = ''
  diagnosisScores.value = {}
try {
    const response = await fetch(`${API_BASE_URL}/resume/diagnose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({
        resume_text: resumeText.value,
        target_role: targetRole.value,
        jd_text: jdText.value,
        provider_id: llmProviderStore.getCurrentProviderId() || undefined
      })
    })

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}))
      throw new Error(errorData.detail || `请求失败 (HTTP ${response.status})`)
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let currentEvent = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        if (line.startsWith('event:')) {
          currentEvent = line.substring(6).trim()
        } else if (line.startsWith('data:')) {
          const dataStr = line.substring(5).trim()
          if (!dataStr) continue

          if (currentEvent === 'reply') {
            try {
              const parsed = JSON.parse(dataStr)
              const content = parsed?.payload?.content || ''
              if (content) {
                displayedResult.value += content
                diagnosisResult.value += content
                scrollToBottom()
              }
            } catch {}
          }
        }
      }
    }

    if (!displayedResult.value) throw new Error("未收到报告，请重试。")
    if (displayedResult.value) {
      isComplete.value = true
      const scores = extractScoresFromResult(diagnosisResult.value)
      if (scores) {
        diagnosisScores.value = { ...diagnosisScores.value, ...scores }
        // Phase 1：打通 Dashboard 右侧雷达图 —— 简历诊断完成时写入 resume 快照
        userStore.updateRadarFromResume(scores)
      }
      const cleanedDisplay = displayedResult.value.replace(/```json\s*[\s\S]*?\s*```/g, '').trim()
      displayedResult.value = cleanedDisplay
      const cleanedDiagnosis = diagnosisResult.value.replace(/```json\s*[\s\S]*?\s*```/g, '').trim()
      diagnosisResult.value = cleanedDiagnosis

      // ── 自动保存到 PostgreSQL（session upsert，幂等） ──
      try {
        await upsertSession(currentSessionId.value, {
          record_type: 'resume_diagnosis',
          user_input: `目标岗位：${targetRole.value || '未指定'}`,
          ai_result: cleanedDiagnosis.slice(0, 5000),
          scores: scores || diagnosisScores.value,
          extra_data: {
            resume_text: resumeText.value.slice(0, 3000),
            target_role: targetRole.value,
            jd_text: jdText.value.slice(0, 2000)
          },
          chat_history: [
            { role: 'user', content: `简历诊断请求 - 目标岗位：${targetRole.value || '未指定'}` },
            { role: 'ai', content: cleanedDiagnosis.slice(0, 5000) }
          ]
        })
      } catch (saveErr) {
        console.error('简历诊断自动保存失败:', saveErr)
        // 保存失败不阻断诊断结果展示
      }
    }
  } catch (err) {
    console.error('诊断请求失败:', err)
    // 错误透传纪律：直接展示原始错误内容；仅在 message 缺失时使用 llm_service.js 既定的兜底字符串
    error.value = err && err.message ? err.message : '网络连接异常，请重试'
  } finally {
    isDiagnosing.value = false
  }
}

const goToMockInterview = () => {
  localStorage.setItem('resume_text', resumeText.value)
  localStorage.setItem('target_role', targetRole.value)
  localStorage.setItem('jd_content', jdText.value)
  router.push('/premium-interview')
}

const initResume = async () => {
  const recordId = route.query.id
  if (recordId) {
    isRestoring.value = true
    try {
      const res = await fetch(`${API_BASE_URL.replace('/api', '')}/api/history/${recordId}`, {
        headers: { ...getAuthHeaders() }
      })
      if (res.ok) {
        const data = await res.json()
        if (data.success && data.data) {
          const record = data.data

          if (record.extra_data) {
            try {
              const extra = typeof record.extra_data === 'string' ? JSON.parse(record.extra_data) : record.extra_data
              if (extra.resume_text) resumeText.value = extra.resume_text
              if (extra.target_role) targetRole.value = extra.target_role
              if (extra.jd_text) jdText.value = extra.jd_text
            } catch {}
          }

          if (record.user_input) {
            const match = record.user_input.match(/目标岗位: (.+)/)
            if (match && !targetRole.value) targetRole.value = match[1]
          }

          let rawResult = record.ai_result || ''

          if (record.scores) {
            try {
              const scores = typeof record.scores === 'string' ? JSON.parse(record.scores) : record.scores
              const required = ['keywordMatch', 'experienceQuality', 'dataDriven', 'skillCompleteness', 'layoutLogic', 'coreCompetitiveness']
              if (required.every(k => k in scores)) {
                diagnosisScores.value = { ...diagnosisScores.value, ...scores }
                // Phase 1：历史记录恢复时同步更新雷达图快照
                userStore.updateRadarFromResume(scores)
              }
            } catch {}
          }

          const cleanedResult = rawResult.replace(/```json\s*[\s\S]*?\s*```/g, '').trim()
          diagnosisResult.value = cleanedResult
          displayedResult.value = cleanedResult

          // 恢复 session_id，后续再保存时 upsert 到同一条记录
          if (record.session_id) {
            currentSessionId.value = record.session_id
          }

          isComplete.value = true
          return
        }
      }
    } catch (err) {
      console.error('恢复历史记录失败:', err)
    } finally {
      isRestoring.value = false
    }
  }

  const globalResume = localStorage.getItem('resume_text')
  if (globalResume) {
    resumeText.value = globalResume
    uploadedFileName.value = '已加载全局简历'
  }

  // 优先读 userStore，降级兼容 target_role / target_job 两个键名
  targetRole.value = userStore.targetJob
    || localStorage.getItem('target_role')
    || localStorage.getItem('target_job')
    || ''

  // 补全 jdText 读取（原先完全缺失），多键名降级策略与 PremiumInterview 保持一致
  jdText.value = userStore.jobDescription
    || localStorage.getItem('job_description')
    || localStorage.getItem('current_interview_jd')
    || localStorage.getItem('jd_content')
    || ''
}

const reading = ref(false)
const compare = ref(false)
const editor = ref(null)
const snapshot = ref(null)
const busy = computed(() => isParsing.value || isDiagnosing.value || isRestoring.value)
function remember() {
  snapshot.value = { text:resumeText.value, role:targetRole.value, jd:jdText.value }
  compare.value = false
}
const changed = computed(() => isComplete.value && snapshot.value && (
  snapshot.value.text !== resumeText.value || snapshot.value.role !== targetRole.value || snapshot.value.jd !== jdText.value))
const scored = computed(() => isComplete.value && DIAGNOSIS_LABELS.every(k => Number.isFinite(diagnosisScores.value[k])))
const quotes = computed(() => [...new Set(Array.from(displayedResult.value.matchAll(/[“「"]([^”」"\n]{4,120})[”」"]/g), m=>m[1]).filter(q=>resumeText.value.includes(q)))])
async function locate(q) {
  const start = resumeText.value.indexOf(q)
  if (start < 0) return
  reading.value = false
  await nextTick()
  editor.value.scrollIntoView({ block: 'center' })
  editor.value.focus({ preventScroll: true })
  editor.value.setSelectionRange(start,start+q.length)
}
async function run() {
  remember()
  reading.value = true
  await nextTick()
  if (window.matchMedia('(max-width:820px)').matches) window.scrollTo(0, 0)
  await startDiagnosis()
  await nextTick()
  resultContainer.value?.scrollTo(0,0)
}
const checks = computed(()=>[
  ['简历正文',resumeText.value.trim(),resumeText.value.trim()?'已载入，核对项目职责和结果后即可诊断。':'上传文件或粘贴文字，这是唯一必填项。'],
  ['目标岗位',targetRole.value.trim(),targetRole.value.trim() || '填写职位名称，让建议更贴近求职方向。'],
  ['岗位描述',jdText.value.trim(),jdText.value.trim()?'已添加岗位描述。':'加入招聘要求，便于逐项对照技能和经历。']
])
onMounted(async () => {
  await initResume()
  if (isComplete.value) { remember(); reading.value = true }
})
onUnmounted(() => {})
</script>

<template>
<div class="studio" :class="{reading}">
  <header>
    <button @click="router.push('/dashboard')"><ArrowLeft/> 工作台</button>
    <span>/</span><strong>简历诊断</strong>
    <div class="engine"><GlobalProviderSwitcher compact placement="bottom-right"/></div>
  </header>
  <nav><button :aria-pressed="!reading" @click="reading=false">简历与岗位</button><button :aria-pressed="reading" @click="reading=true">诊断报告</button></nav>
  <main>
    <section class="source">
      <div class="line"><h2><FileText/> 简历原文</h2><small>{{resumeCharCount}} 字</small>
        <button class="link" :disabled="busy" @click="$refs.fileInput.click()"><Paperclip/>上传简历</button>
      </div>
      <input hidden ref="fileInput" type="file" :accept="ACCEPTED_EXTENSIONS" @change="handleFileSelect"/>
      <div class="paper" :class="{over:dropZoneActive}" data-test="upload-dropzone"
        @dragover.prevent="dropZoneActive=true" @dragleave="dropZoneActive=false" @drop.prevent="dropZoneActive=false; if(!busy) handleFileDrop($event)">
        <button v-if="!resumeText" class="drop" :disabled="busy" @click="$refs.fileInput.click()">
          <ScanLine/> 拖入文件，或点击上传
          <small>PDF / Word / TXT / JPG / PNG / WEBP · 支持扫描件 OCR</small>
        </button>
        <small v-if="isParsing || uploadedFileName" role="status">{{isParsing ? (isScanPdfDetected?'视觉扫描中…':'正在解析…') : uploadedFileName}}</small>
        <textarea ref="editor" aria-label="简历正文" v-model="resumeText" :readonly="busy" placeholder="也可以在这里直接粘贴简历正文…"></textarea>
      </div>
      <div class="line"><h2><Briefcase/> 目标岗位</h2><small>选填</small><button v-if="changed" class="link" @click="compare=!compare">{{compare?'收起':'对照诊断时的原文'}}</button></div>
      <pre v-if="changed && compare">{{snapshot.text}}<template v-if="snapshot.role">

目标岗位 · {{snapshot.role}}</template><template v-if="snapshot.jd">
岗位描述 · {{snapshot.jd}}</template></pre>
      <input type="text" aria-label="目标岗位" data-test="target-role-input" v-model="targetRole" :readonly="busy" placeholder="例如：产品设计师"/>
      <textarea class="jd" aria-label="岗位描述" v-model="jdText" :readonly="busy" placeholder="粘贴岗位描述，了解哪些要求还缺少经历支撑。"></textarea>
      <div class="line"><small>岗位描述 {{jdCharCount}} 字 · 表单完整度 {{formReadiness}}%</small>
        <button class="primary" data-test="diagnose-trigger" :disabled="busy || !resumeText.trim()" @click="run"><Sparkles/>{{isDiagnosing?'诊断中…':isComplete?'重新诊断':'开始诊断'}}</button>
      </div>
    </section>
    <section class="report" ref="resultContainer">
      <div class="line"><h2 data-test="report-title"><ScanLine/> 诊断报告</h2>
        <small role="status">{{busy?'处理中':changed?'材料已修改 · 报告对应上次提交':isComplete?'已完成':error?'未完成':'等待诊断'}}</small>
        <TTSButton v-if="displayedResult" variant="inline" :text="displayedResult" :cache-key="'resume:'+currentSessionId+':diagnosis'" :disabled="isDiagnosing"/>
      </div>
      <div v-if="error" role="alert" data-test="error-display">{{error}} <button class="link" @click="reading=false">检查材料</button></div>
      <template v-if="displayedResult">
        <div class="summary" v-if="scored" data-test="radar-container">
          <CyberRadarChart :chartData="cyberRadarChartData" height="204px"/>
          <div><div class="measure" v-for="(k,i) in DIAGNOSIS_LABELS" :key="k" data-test="report-item">{{DIAGNOSIS_LABEL_CN[i]}}<meter min="0" max="100" :value="diagnosisScores[k]"/><b>{{diagnosisScores[k]}}</b></div></div>
        </div>
        <p v-else-if="isComplete">本次报告未提供完整的六维评分。</p>
        <div v-if="quotes.length" class="evidence"><strong>对照原文</strong> · 选择报告引用，定位到简历中修改
          <button v-for="q in quotes" :key="q" @click="locate(q)">“{{q}}” ↗</button>
        </div>
        <article class="markdown-body" data-test="report-item" v-html="marked.parse(displayedResult)"/>
        <button class="primary" v-if="isComplete" @click="goToMockInterview" data-test="mock-interview-cta">用当前简历模拟面试 ↗</button>
      </template>
      <p v-else-if="busy">正在读取材料，请稍候…</p>
      <template v-else>
        <div class="intro"><div><small>诊断准备</small><h1>{{resumeText.trim()?'检查岗位匹配度':'从一份简历开始'}}</h1><p>结合岗位要求，找出需要补充的经历和成果。</p></div>
          <svg viewBox="0 0 160 160" aria-hidden="true"><g v-for="n in 12" :key="n" :transform="'rotate('+n*5+' 80 80)'"><path d="M80 10 141 45 141 115 80 150 19 115 19 45Z" fill="none" stroke="#b799ff" :opacity="n/14"/></g></svg>
        </div>
        <h3>材料检查</h3>
        <div class="check" v-for="(item,i) in checks" :key="i"><b>{{item[1]?'✓':'0'+(i+1)}}</b><div><strong>{{item[0]}}</strong><p>{{item[2]}}</p></div></div>
        <h3>报告评估维度</h3><div class="keys"><span v-for="d in DIAGNOSIS_LABEL_CN" :key="d">{{d}}</span></div>
      </template>
    </section>
  </main>
  <footer><SidebarEducationPlaceholder data-test="sidebar-placeholder"/></footer>
</div>
</template>
<style scoped>
.studio{min-height:100dvh;background:#11101a;color:#f4f1ff;--line:#383445;--muted:#bbb7cd;padding:0 4vw 28px}
header,.line,h2,button,nav,.intro,.check,.measure{display:flex;align-items:center;gap:10px}
header,main,footer,nav{max-width:1410px;margin:auto}
header{height:72px;border-bottom:1px solid var(--line);margin-bottom:24px}
header button,small,p,.evidence{color:var(--muted);font-size:14px}
.engine{margin-left:auto}
main{display:grid;grid-template-columns:1fr 1.15fr;gap:22px}
section{min-width:0;background:#1b1927;border:1px solid var(--line);border-radius:20px;padding:0 24px 22px;overflow-wrap:anywhere}
.line{min-height:66px;flex-wrap:wrap}
.line small{margin-left:auto;font-size:12px}
h2{font-size:18px;font-weight:650}
svg{width:18px;height:18px;color:#b99aff}
.link{color:#c4aaff;font-size:14px}
button{cursor:pointer}
button:hover{filter:brightness(1.2)}
:focus-visible{outline:2px solid #c4aaff;outline-offset:2px}
.paper,input[type=text],textarea.jd,pre{background:#12111c;border:1px solid #454053;border-radius:12px;width:100%;padding:14px}
.paper{display:flex;flex-direction:column;gap:12px;min-height:340px}
.paper:focus-within,.over{border-color:#ad89ff}
.paper textarea{flex:1;outline:none;resize:none;line-height:1.85;min-height:150px}
.drop{border:1px dashed #8261b7;border-radius:10px;background:#282139;flex-direction:column;justify-content:center;padding:22px 10px;color:#dfceff}
.drop svg{width:30px;height:30px}
.drop small{font-size:12px}
textarea.jd{height:104px;margin:12px 0;resize:vertical}
textarea::placeholder,input::placeholder{color:#9f99b3}
pre{white-space:pre-wrap;max-height:220px;overflow:auto;margin-bottom:10px}
.primary{background:#784ae2;border-radius:10px;padding:12px 18px;font-weight:600;justify-content:center}
.primary svg{color:white}
.primary:disabled{background:#39354b;color:#c6bed9;cursor:default}
.report{max-height:max(750px,calc(100dvh - 120px));overflow:auto}
.report>.line{border-bottom:1px solid var(--line);margin-bottom:18px}
.intro{justify-content:space-between;padding:20px 24px;background:linear-gradient(110deg,#302348,#211d37);border-radius:14px}
.intro svg{width:30%;height:auto;flex:none}
.intro small,.check b{color:#c6abff}
h1{font-size:clamp(22px,2vw,32px);font-weight:650;margin:9px 0}
p{line-height:1.75}
h3{font-size:16px;font-weight:600;margin:25px 0 10px}
.check{border-bottom:1px solid var(--line);padding:14px 0;gap:18px}
.check b{font:14px monospace}
.check strong{font-size:15px}
.keys{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.keys span{padding:10px 0;background:#262235;text-align:center;border-radius:8px;font-size:14px;color:#d3c8e9}
.summary{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:center;gap:12px}
.measure{font-size:13px;margin:9px 0}
meter{min-width:0;flex:1}
meter::-webkit-meter-optimum-value{background:#ac8aff}
.measure b{width:25px;color:#d6baff}
.evidence{background:#2b2341;border-left:3px solid #ad84ff;padding:14px 16px;margin:16px 0}
.evidence button{color:#e0d3ff;margin-top:9px;text-align:left}
article{margin:20px 0}
[role=alert]{color:#ffbcb9}
footer{width:210px;padding-top:18px}
nav{display:none}
@media(max-width:1100px){.studio{padding-inline:2vw}main{gap:12px}section{padding-inline:15px}.summary{grid-template-columns:1fr}.intro{padding:16px}.keys span{font-size:12px}}
@media(max-width:820px){.studio{padding-inline:12px}header{height:60px;font-size:14px;gap:6px;margin-bottom:12px}header button{font-size:0;gap:0;padding:7px}main{display:block}nav{display:flex;margin-bottom:12px;background:#211e30;border-radius:10px;padding:4px}nav button{flex:1;justify-content:center;padding:9px;font-size:14px}nav [aria-pressed=true]{background:#53368f;border-radius:8px}.studio:not(.reading) .report,.reading .source{display:none}.report{max-height:none}.paper{min-height:250px}.line{min-height:56px;gap:6px}h2{font-size:16px}.source>.line:last-child{justify-content:space-between}.source>.line:last-child small{margin:0}.primary{font-size:14px;padding:11px}.drop{padding:14px 6px}.intro svg{width:23%}.intro h1{font-size:19px}.intro p{font-size:13px}.keys{grid-template-columns:repeat(2,1fr)}}
.markdown-body {
  color: rgba(233, 213, 255, 0.9);
  font-size: 14px;
  line-height: 1.85;
  word-wrap: break-word;
}

.markdown-body :deep(h1) {
  font-size: 1.5em;
  font-weight: 800;
  margin: 0 0 0.5em;
  padding-bottom: 0.25em;
  background: linear-gradient(135deg, #c084fc, #818cf8);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  border-bottom: 1px solid rgba(168, 85, 247, 0.12);
}

.markdown-body :deep(h2) {
  font-size: 1.25em;
  font-weight: 700;
  margin: 1em 0 0.4em;
  background: linear-gradient(135deg, #a855f7, #6366f1);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
}

.markdown-body :deep(h3) {
  font-size: 1.08em;
  font-weight: 600;
  margin: 0.7em 0 0.3em;
  background: linear-gradient(135deg, #c084fc, #a78bfa);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
}

.markdown-body :deep(strong), .markdown-body :deep(b) {
  color: #c084fc;
  font-weight: 700;
}

.markdown-body :deep(p) {
  margin: 0.55em 0;
  color: rgba(233, 213, 255, 0.85);
}

.markdown-body :deep(ul), .markdown-body :deep(ol) {
  padding-left: 1.5em;
  margin: 0.5em 0;
}

.markdown-body :deep(li) {
  margin: 0.3em 0;
  color: rgba(233, 213, 255, 0.82);
}

.markdown-body :deep(li)::marker {
  color: #a855f7;
}

.markdown-body :deep(table) {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  margin: 0.8em 0;
  border: 1px solid rgba(168, 85, 247, 0.12);
  border-radius: 8px;
  overflow: hidden;
  background: rgba(0, 0, 0, 0.15);
}

.markdown-body :deep(thead) { background: rgba(168, 85, 247, 0.06); }

.markdown-body :deep(th) {
  padding: 8px 12px;
  text-align: left;
  font-weight: 600;
  color: #c084fc;
  font-size: 12px;
  border-bottom: 1px solid rgba(168, 85, 247, 0.15);
}

.markdown-body :deep(td) {
  padding: 7px 12px;
  font-size: 12px;
  color: rgba(233, 213, 255, 0.78);
  border-bottom: 1px solid rgba(168, 85, 247, 0.06);
}

.markdown-body :deep(tr:hover td) { background: rgba(168, 85, 247, 0.04); }

.markdown-body :deep(blockquote) {
  border-left: 2px solid rgba(168, 85, 247, 0.3);
  padding: 0.3em 0.8em;
  margin: 0.6em 0;
  background: rgba(168, 85, 247, 0.03);
  border-radius: 0 6px 6px 0;
  color: rgba(233, 213, 255, 0.7);
}

.markdown-body :deep(code) {
  background: rgba(168, 85, 247, 0.08);
  padding: 0.1em 0.35em;
  border-radius: 3px;
  font-size: 0.88em;
  color: #d8b4fe;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
}

.markdown-body :deep(pre) {
  background: rgba(0, 0, 0, 0.3);
  border: 1px solid rgba(168, 85, 247, 0.1);
  border-radius: 8px;
  padding: 0.8em;
  overflow-x: auto;
  margin: 0.6em 0;
}

.markdown-body :deep(pre code) {
  background: none;
  padding: 0;
  color: rgba(233, 213, 255, 0.85);
}

.markdown-body :deep(hr) {
  border: none;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(168, 85, 247, 0.2), transparent);
  margin: 1.2em 0;
}
</style>
