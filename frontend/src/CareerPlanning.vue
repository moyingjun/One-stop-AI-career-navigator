<script setup>
import { ref, computed, nextTick, onMounted, onUnmounted, shallowRef } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ArrowLeft, Compass, Map, Target, Loader2, FileText, Copy, Download, Route, Flag, Wrench, UserCircle2 } from 'lucide-vue-next'
import { marked } from 'marked'
import FeaturePageShell from './components/FeaturePageShell.vue'
import ActionDock from './components/ActionDock.vue'
import SidebarEducationPlaceholder from './components/SidebarEducationPlaceholder.vue'
import GlobalProviderSwitcher from './components/GlobalProviderSwitcher.vue'
import TTSButton from './components/TTSButton.vue'
import { showToast, resolveLoader } from '@/utils/uiFallbacks.js'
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

// 当前规划会话 ID（用于 session upsert 幂等保存）
const currentSessionId = ref(generateSessionId('career'))

const resumeText = ref('')
const userConfusion = ref('')
const reportResult = ref('')
const displayedResult = ref('')
const isGenerating = ref(false)
const isComplete = ref(false)
const error = ref('')

const resultContainer = ref(null)

// 通过 uiFallbacks.resolveLoader() 异步解析 StreamingLoader 组件，
// 缺失时降级到 InlineLoaderFallback（受 Requirement 8.6 / 8.8 约束）
const Loader = shallowRef(null)

const scrollToBottom = () => {
  nextTick(() => {
    if (resultContainer.value) {
      resultContainer.value.scrollTop = resultContainer.value.scrollHeight
    }
  })
}

const isResumeValid = ref(false)

const recommendedQuestions = ref([])
const isLoadingSuggestions = ref(false)

const parsedReport = computed(() => {
  if (!displayedResult.value) return ''
  return marked.parse(displayedResult.value)
})

// FeaturePageShell stage badges：路线图 / 阶段目标 / 能力缺口
const stageBadges = [
  { label: '路线图', tone: 'cyan' },
  { label: '阶段目标', tone: 'blue' },
  { label: '能力缺口', tone: 'purple' }
]

// 用户画像卡的展示字段（仅前端 UI 拼接，不影响业务请求体）
const profileTargetJob = computed(() => userStore.targetJob || '')
const profileResumePreview = computed(() => {
  const text = (resumeText.value || '').trim()
  if (!text) return ''
  return text.length > 120 ? text.slice(0, 120) + '…' : text
})
const profileCharCount = computed(() => (resumeText.value || '').length)

// 路线占位卡：0-3 / 3-6 / 6-12 月（仅展示层信息架构，不发起请求）
const fillConfusion = (text) => {
  userConfusion.value = text
}

const loadSuggestions = async () => {
  if (!resumeText.value || resumeText.value.trim().length < 20) return

  isLoadingSuggestions.value = true
  try {
    const response = await fetch(`${API_BASE_URL}/career/suggestions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resume_text: resumeText.value })
    })

    if (!response.ok) throw new Error(`HTTP ${response.status}`)

    const data = await response.json()
    if (data.suggestions && data.suggestions.length > 0) {
      recommendedQuestions.value = data.suggestions
    }
  } catch (err) {
    console.error('加载推荐问题失败:', err)
    recommendedQuestions.value = [
      '简历缺乏亮点怎么补救？',
      '非科班如何进大厂？',
      '项目经验太简单怎么办？',
      '技术栈太旧如何转型？'
    ]
  } finally {
    isLoadingSuggestions.value = false
  }
}

const copyReport = async () => {
  try {
    await navigator.clipboard.writeText(reportResult.value)
    showToast('已复制蓝图到剪贴板', { type: 'success' })
  } catch {
    const textarea = document.createElement('textarea')
    textarea.value = reportResult.value
    document.body.appendChild(textarea)
    textarea.select()
    document.execCommand('copy')
    document.body.removeChild(textarea)
    showToast('已复制蓝图到剪贴板', { type: 'success' })
  }
}

const exportTxt = () => {
  const blob = new Blob([reportResult.value], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `职业规划蓝图_${new Date().toLocaleDateString('zh-CN').replace(/\//g, '-')}.txt`
  a.click()
  URL.revokeObjectURL(url)
}

const generatePlan = async () => {
  if (!userConfusion.value.trim()) {
    // 客户端预校验提示走 showToast，不污染 error.value（后者保留给后端透传错误）
    showToast('请输入您的职业困惑或未来期望', { type: 'error' })
    return
  }

  isGenerating.value = true
  isComplete.value = false
  reportResult.value = ''
  displayedResult.value = ''
  error.value = ''

  try {
    const response = await fetch(`${API_BASE_URL}/career/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resume_text: resumeText.value,
        user_confusion: userConfusion.value,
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
                reportResult.value += content
                scrollToBottom()
              }
            } catch {}
          } else if (currentEvent === 'error') {
            // SSE error 事件：直接透传后端 message，禁止前缀/后缀/模板包装（用户补充约束 a）
            try {
              const parsed = JSON.parse(dataStr)
              const msg = parsed?.payload?.message || parsed?.message || ''
              if (msg) error.value = msg
            } catch {}
          }
        }
      }
    }

    if (displayedResult.value) {
      isComplete.value = true

      // ── 自动保存到 PostgreSQL（session upsert，幂等） ──
      try {
        await upsertSession(currentSessionId.value, {
          record_type: 'career_plan',
          user_input: (userConfusion.value || '').slice(0, 200),
          ai_result: (reportResult.value || '').slice(0, 5000),
          scores: {},
          extra_data: {
            resume_text: (resumeText.value || '').slice(0, 3000),
            user_confusion: userConfusion.value,
            target_goal: userStore.targetGoal || ''
          },
          chat_history: [
            { role: 'user', content: userConfusion.value },
            { role: 'ai', content: (reportResult.value || '').slice(0, 5000) }
          ]
        })
      } catch (saveErr) {
        console.error('职业规划自动保存失败:', saveErr)
      }
    }
  } catch (err) {
    console.error('职业规划请求失败:', err)
    // 错误透传纪律：直接展示后端 / 网络层原始 message，不再添加任何前缀 / 后缀 / 模板包装
    error.value = err && err.message ? err.message : '网络连接异常，请重试'
  } finally {
    isGenerating.value = false
  }
}

onMounted(async () => {
  // 异步解析 Loader 组件（真实 StreamingLoader.vue 缺失时降级到 InlineLoaderFallback）
  Loader.value = await resolveLoader()

  const recordId = route.query.id
  if (recordId) {
    isRestoring.value = true
    try {
      // 走 historyClient.loadRecordById,内部已带 getAuthHeaders,
      // 解决之前裸 fetch 不带 JWT 在登录态下被 401 的问题。
      const record = await loadRecordById(recordId)
      if (record) {
        reportResult.value = record.ai_result || ''
        displayedResult.value = record.ai_result || ''
        if (record.user_input) {
          const match = record.user_input.match(/困惑: (.+)/)
          if (match) submitted.value = userConfusion.value = match[1]
        }
        // 恢复 session_id，后续再保存时 upsert 到同一条记录
        if (record.session_id) {
          currentSessionId.value = record.session_id
        }
        isComplete.value = true
        editing.value = false
        return
      }
    } catch (err) {
      console.error('恢复历史记录失败:', err)
    } finally {
      isRestoring.value = false
    }
  }

  // 简历来源：优先 userStore，降级 localStorage（保持向后兼容）
  const sourceResume = userStore.resumeText || localStorage.getItem('resume_text') || ''
  if (sourceResume) {
    resumeText.value = sourceResume
    isResumeValid.value = sourceResume.trim().length >= 20
    if (isResumeValid.value) loadSuggestions()
  }
})

onUnmounted(() => {})
const submitted = ref('')
const editing = ref(true)
const current = ref(0)
const chapters = computed(() => {
  if (!isComplete.value) return []
  return marked.lexer(displayedResult.value).filter(t => t.type === 'heading').map(t => t.text)
})
function jump(i) {
  current.value = i
  const el = resultContainer.value?.querySelectorAll('h1,h2,h3,h4,h5,h6')[i]
  el?.setAttribute('tabindex','-1')
  el?.focus({preventScroll:true})
  el?.scrollIntoView({block:'start'})
}
async function submit() {
  editing.value = false
  submitted.value = userConfusion.value
  current.value = 0
  window.scrollTo(0,0)
  await generatePlan()
  if (!displayedResult.value) editing.value = true
  if (!displayedResult.value && !error.value) error.value = '未收到规划内容，请重新生成。'
}
</script>
<template>
<div class="atlas">
<header><button @click="router.push('/dashboard')"><ArrowLeft/> 工作台</button><GlobalProviderSwitcher/></header>
<main>
<div class="heading"><Compass/><h1 data-test="career-page-title">职业规划</h1>
<button v-if="displayedResult && !isGenerating" @click="editing=!editing">{{ editing ? '返回路线' : '调整目标' }}</button></div>
<section v-if="editing" data-test="career-empty">
<div class="banner">
<svg viewBox="0 0 440 180" aria-hidden="true">
<path v-for="i in 24" :key="i" :d="'M0 '+(120+i*3)+' C130 '+(180-i*6)+' 190 '+(10+i*7)+' 370 42 T460 10'" fill="none" stroke="#a994ff" opacity=".32"/>
<circle v-for="r in [5,14,26]" :key="r" cx="370" cy="42" :r="r" stroke="#dacfff" :fill="r===5?'white':'none'"/>
</svg>
<small>规划起点</small><h2>{{profileTargetJob || '你想走向哪个岗位？'}}</h2>
<div data-test="career-stage-badges"><span v-for="s in stageBadges" :key="s.label" data-test="stage-badge">{{s.label}}</span></div>
</div>
<div class="step"><b>01</b><div><h3>经历与背景</h3>
<details v-if="isResumeValid"><summary>已读取简历 · {{profileCharCount}} 字</summary>{{profileResumePreview}}</details>
<p v-else>未读取到完整简历，可在下方描述你的经验和当前技能。</p></div></div>
<div class="step"><b>02</b><div><h3><label for="goal">这次规划要解决什么问题？</label></h3>
<textarea id="goal" v-model="userConfusion" data-test="career-confusion-input" placeholder="写下目标岗位、已有经验、可投入的时间，以及目前最大的困难。" @keydown.ctrl.enter.prevent="userConfusion.trim() && submit()"/>
<div data-test="career-suggestion-chips"><small v-if="isLoadingSuggestions">正在读取建议…</small><button v-for="q in recommendedQuestions" :key="q" data-test="career-suggestion-chip" @click="fillConfusion(q)">{{q}}</button></div>
</div></div>
<footer><button class="primary" data-test="career-generate-btn" :disabled="isGenerating || !userConfusion.trim()" @click="submit"><Route/>{{displayedResult?'重新生成路线':'生成职业路线'}}</button></footer>
</section>
<aside v-if="error" role="alert" data-test="error-display">{{error}}</aside>
<section v-show="!editing">
<div class="brief"><small>规划问题</small><h3>{{submitted || '历史规划'}}</h3>
<div class="tools"><TTSButton variant="inline" :text="reportResult" :cache-key="'career:'+currentSessionId+':plan'" :disabled="isGenerating"/>
<template v-if="isComplete"><button data-test="career-copy-btn" @click="copyReport"><Copy/>复制</button><button data-test="career-export-btn" @click="exportTxt"><Download/>导出 TXT</button></template></div></div>
<p v-if="isGenerating" role="status" data-test="career-loading">正在生成路线…</p>
<div class="route" :class="{indexed:chapters.length}">
<nav v-if="chapters.length" aria-label="报告目录"><button v-for="(title,i) in chapters" :key="i" :aria-current="i===current?'location':undefined" @click="jump(i)"><b>{{String(i+1).padStart(2,'0')}}</b>{{title}}</button></nav>
<article ref="resultContainer" data-test="career-blueprint" v-html="parsedReport"></article></div>
</section>
<SidebarEducationPlaceholder/>
</main></div></template>
<style scoped>
.atlas{min-height:100dvh;background:#10101b;color:#f6f5ff;font-size:15px;line-height:1.65;overflow-wrap:anywhere}
header,.heading,footer,.tools,button{display:flex;align-items:center;gap:12px}
header{justify-content:space-between;padding:14px 4%;border-bottom:1px solid #303040}
main{width:min(990px,92%);margin:auto;padding:26px 0 80px}
.heading{margin-bottom:20px}.heading button,footer button{margin-left:auto}
h1,h2,h3{font-weight:650}h1{font-size:25px}h2{font-size:clamp(24px,3vw,34px);max-width:69%;position:relative}h3{font-size:18px}
section{background:#1a1a29;border:1px solid #39384d;border-radius:20px}
.banner,.brief{position:relative;overflow:hidden;background:linear-gradient(115deg,#352660,#221e3c);border-radius:20px 20px 0 0;padding:30px 5%}
.banner svg{position:absolute;right:0;height:100%;width:49%;top:0}
small,span,b,summary{color:#cec2ff;font-size:14px}
span{margin-right:20px}summary{cursor:pointer}p,details{color:#c3c4d8;margin-top:6px}
.step{display:grid;grid-template-columns:45px minmax(0,1fr);margin:0 5%;padding:25px 0;border-bottom:1px solid #36354a}
b{font:600 15px monospace;padding-top:6px}
textarea{display:block;width:100%;min-height:132px;background:#11111e;border:1px solid #504b69;border-radius:12px;padding:15px;margin:14px 0;color:white}
button{padding:9px 14px;color:#e3ddff;background:#ffffff09;border:1px solid #ffffff1f;border-radius:10px;text-align:left;justify-content:center}
button:hover,button[aria-current]{background:#42376d;color:white}
button:disabled{opacity:.55}button svg{width:17px;height:17px}
:focus-visible{outline:2px solid #bba4ff;outline-offset:2px}
footer{padding:20px 5%}.primary{background:#7146dd;color:white;font-weight:600;padding:12px 22px}
.tools,[data-test=career-suggestion-chips]{display:flex;flex-wrap:wrap;gap:8px;font-size:14px}
.tools{margin-top:15px}.route{padding:4%}.indexed{display:grid;grid-template-columns:26% minmax(0,1fr);gap:5%}
nav{align-self:start;position:sticky;top:16px;max-height:85vh;overflow:auto}
nav button{justify-content:flex-start;width:100%;background:none;border-color:transparent;margin-bottom:5px}
article{line-height:1.95;color:#d7d8e9;font-size:16px;min-width:0}
article :deep(:is(h1,h2,h3,h4,h5,h6)){font-size:20px;color:#e1d7ff;font-weight:650;margin:26px 0 10px;scroll-margin-top:25px}
article :deep(:first-child){margin-top:0}
article :deep(li){list-style:disc;margin:6px 0 6px 20px}article :deep(ol>li){list-style:decimal}
article :deep(table),article :deep(pre){display:block;overflow:auto}
aside,section>p{padding:18px;color:#ffc7c7}
@media(max-width:720px){
main{padding-top:16px}.indexed{display:block}nav{position:static;max-height:210px;margin-bottom:20px}
.step{grid-template-columns:30px minmax(0,1fr);padding:18px 0}
.banner svg{width:40%;opacity:.6}.banner{padding:22px 5%}
footer button{width:100%}h1{font-size:20px}h3{font-size:16px}button{padding:9px;font-size:14px}
}
</style>