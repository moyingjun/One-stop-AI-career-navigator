<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { vAutoAnimate } from '@formkit/auto-animate/vue'
import {
  ArrowLeft,
  Bot,
  Bookmark,
  Compass,
  FileText,
  History,
  Loader2,
  Search,
  Star,
  Trash2,
  X
} from 'lucide-vue-next'
import CustomDropdown from '@/components/CustomDropdown.vue'
import { getAuthHeaders } from '@/services/authService.js'
import { showToast } from '@/utils/uiFallbacks.js'
import {
  normalizeRecordType,
  matchesFilter,
  resolveHistoryRoute,
  getRecordColorClass
} from '@/utils/historyRecordTypes.js'

const router = useRouter()

const isLocalDev = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
const API_BASE_URL = isLocalDev ? 'http://127.0.0.1:8000/api' : '/api'

const historyRecords = ref([])
const isLoading = ref(true)
const expanded = ref(null)
const searchQuery = ref('')
const filterCategory = ref('all')
const filterSaved = ref('all')

/** 类型过滤选项列表，供 CustomDropdown 使用 Requirements: 12.1, 12.2, 12.3, 12.4 */
const categoryFilterOptions = [
  { value: 'all', label: '全部类型' },
  { value: 'resume_diagnosis', label: '简历诊断' },
  { value: 'interview', label: '模拟面试' },
  { value: 'career_plan', label: '职业规划' },
  { value: 'dashboard_chat', label: 'Agent 对话' },
  { value: 'general_chat', label: '职场助理(旧)' }
]
const showClearConfirm = ref(false)
const isClearing = ref(false)
const busyRecordIds = ref(new Set())

const loadFailed = ref(false)
const loadHistory = async () => {
  loadFailed.value = false
  isLoading.value = true
  try {
    const res = await fetch(`${API_BASE_URL}/history?limit=100`, {
      headers: { ...getAuthHeaders() }
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    if (!Array.isArray(data.records)) throw new Error('档案格式异常')
    historyRecords.value = data.records
  } catch (err) {
    loadFailed.value = true
    console.error('加载历史记录失败:', err)
  } finally {
    isLoading.value = false
  }
}

const filteredRecords = computed(() => {
  let records = historyRecords.value

  // 收藏状态过滤
  if (filterSaved.value === 'saved') {
    records = records.filter(r => r.is_saved === 1 || r.is_saved === true)
  }

  // 类型过滤:走 utils/historyRecordTypes.js 的 matchesFilter,
  // 不再在本文件维护重复的 record_type / category 兼容判断。
  if (filterCategory.value !== 'all') {
    records = records.filter(r => matchesFilter(r, filterCategory.value))
  }

  // 搜索过滤（保留原有逻辑）
  if (searchQuery.value.trim()) {
    const query = searchQuery.value.toLowerCase()
    records = records.filter(r =>
      String(r.user_input || '').toLowerCase().includes(query) ||
      String(r.ai_result || '').toLowerCase().includes(query)
    )
  }

  return records
})

// 历史卡片显示三件套(label / icon / color)统一从 normalizeRecordType 派生:
//   - normalizeRecordType(record).label    → 中文标签
//   - normalizeRecordType(record).iconKey  → 'file-text' / 'bot' / 'compass' / 'message-square' / 'bookmark' / 'history'
//   - getRecordColorClass(record)          → Tailwind 三件套(text/border/bg)
// 调用方负责把 iconKey 映射到具体 lucide 图标组件。
const ICON_BY_KEY = {
  'file-text':      FileText,
  'bot':            Bot,
  'compass':        Compass,
  'message-square': Bot,        // dashboard_chat 用 Bot 沿用既有视觉
  'bookmark':       Bookmark,
  'history':        History
}

const getCategoryLabel = (record) => normalizeRecordType(record).label

const getCategoryIcon = (record) => {
  const key = normalizeRecordType(record).iconKey
  return ICON_BY_KEY[key] || History
}

const getCategoryColor = (record) => getRecordColorClass(record)

const goToRecord = (record) => {
  // 路由判断也走 utils:UNKNOWN 类型返回 null,本组件不动作。
  const target = resolveHistoryRoute(record)
  if (target?.name === 'route') {
    router.push(target.path)
  }
}

const markBusy = (recordId, busy) => {
  const next = new Set(busyRecordIds.value)
  if (busy) next.add(recordId)
  else next.delete(recordId)
  busyRecordIds.value = next
}

const deleteHistoryRecord = async (record) => {
  markBusy(record.id, true)
  try {
    const res = await fetch(`${API_BASE_URL}/history/${record.id}`, {
      method: 'DELETE',
      headers: { ...getAuthHeaders() }
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    historyRecords.value = historyRecords.value.filter((item) => item.id !== record.id)
  } catch (err) {
    console.error('删除历史记录失败:', err)
  } finally {
    markBusy(record.id, false)
  }
}

const toggleSaveRecord = async (record) => {
  const nextSaved = !record.is_saved
  markBusy(record.id, true)
  try {
    const res = await fetch(`${API_BASE_URL}/history/${record.id}/save`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({ is_saved: nextSaved })
    })

    if (!res.ok) {
      // 收藏夹已满（409）或其他业务错误：解析 detail 给用户看
      let message = '操作失败，请稍后重试'
      try {
        const errBody = await res.json()
        if (errBody?.detail) message = errBody.detail
      } catch {
        // 响应体非 JSON，使用默认文案
      }
      // 关键：不更新本地 record.is_saved，星标状态保持原样
      showToast(message, { type: 'error', duration: 3500 })
      return
    }

    // 仅在请求成功后才更新本地状态
    historyRecords.value = historyRecords.value.map((item) =>
      item.id === record.id ? { ...item, is_saved: nextSaved } : item
    )
  } catch (err) {
    console.error('保存状态切换失败:', err)
    showToast('网络异常，操作失败', { type: 'error', duration: 3000 })
  } finally {
    markBusy(record.id, false)
  }
}

const clearAllHistory = async () => {
  isClearing.value = true
  try {
    const res = await fetch(`${API_BASE_URL}/history/clear`, {
      method: 'DELETE',
      headers: { ...getAuthHeaders() }
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    historyRecords.value = []
    showClearConfirm.value = false
  } catch (err) {
    console.error('清空历史记录失败:', err)
  } finally {
    isClearing.value = false
  }
}

const parseScores = (scores) => {
  try {
    const parsed = typeof scores === 'string' ? JSON.parse(scores) : scores
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

onMounted(loadHistory)
</script>

<template>
  <div class="work-page archive-page min-h-[100dvh] bg-[#050505] relative overflow-hidden text-gray-200">
    <div class="absolute inset-0 pointer-events-none z-0">
      <div class="absolute top-0 left-0 w-[50vw] h-[50vh] bg-gradient-to-br from-purple-600/10 via-pink-500/5 to-transparent blur-3xl animate-pulse-slow"></div>
      <div class="absolute bottom-0 right-0 w-[50vw] h-[50vh] bg-gradient-to-tl from-cyan-500/10 via-blue-500/5 to-transparent blur-3xl animate-pulse-slower"></div>
    </div>

    <div class="relative z-10 flex flex-col h-full">
      <div class="bg-white/[0.02] backdrop-blur-xl border-b border-white/[0.05] px-4 py-4">
        <div class="archive-head max-w-6xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div class="flex items-center gap-3">
            <button aria-label="返回工作台" @click="router.push('/dashboard')" class="p-2 rounded-lg hover:bg-white/5 transition-all duration-300 group">
              <ArrowLeft class="w-5 h-5 text-gray-400 group-hover:text-white transition-colors" />
            </button>
            <div class="flex items-center gap-2">
              <History class="w-6 h-6 text-purple-400" />
              <h1 class="text-xl font-bold text-white">历史档案</h1>
              <span v-if="!isLoading && !loadFailed" class="archive-count">{{ filteredRecords.length }} 条</span>
            </div>
          </div>

          <div class="archive-tools flex flex-wrap items-center gap-3">
            <!-- Segmented Control 收藏过滤 -->
            <div class="flex items-center gap-1 p-1 rounded-lg bg-white/5 backdrop-blur-sm border border-white/10">
              <button
                :aria-pressed="filterSaved === 'all'" @click="filterSaved = 'all'"
                :class="[
                  'px-3 py-1.5 rounded-md text-sm font-medium transition-all duration-200',
                  filterSaved === 'all'
                    ? 'bg-purple-500/20 text-purple-300 shadow-[0_0_10px_rgba(168,85,247,0.3)] border border-purple-500/30'
                    : 'text-gray-400 hover:text-gray-300 hover:bg-white/5'
                ]"
              >
                全部记录
              </button>
              <button
                :aria-pressed="filterSaved === 'saved'" @click="filterSaved = 'saved'"
                :class="[
                  'px-3 py-1.5 rounded-md text-sm font-medium transition-all duration-200',
                  filterSaved === 'saved'
                    ? 'bg-purple-500/20 text-purple-300 shadow-[0_0_10px_rgba(168,85,247,0.3)] border border-purple-500/30'
                    : 'text-gray-400 hover:text-gray-300 hover:bg-white/5'
                ]"
              >
                仅看收藏
              </button>
            </div>
            <div class="relative">
              <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
              <input
                aria-label="搜索记录" v-model="searchQuery"
                type="text"
                placeholder="搜索记录..."
                class="bg-white/5 border border-white/10 rounded-lg py-2 pl-9 pr-4 text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-purple-500/50 w-48 md:w-64 transition-all duration-300"
              />
            </div>
            <!-- 类型过滤下拉：使用 CustomDropdown 替换原生 select Requirements: 11.9, 12.1-12.4 -->
            <div class="archive-select w-44">
              <CustomDropdown
                v-model="filterCategory"
                :options="categoryFilterOptions"
                placeholder="全部类型"
              />
            </div>
            <button
              v-if="historyRecords.length > 0"
              @click="showClearConfirm = true"
              class="px-3 py-2 rounded-lg border border-red-500/25 bg-red-500/5 text-sm text-red-300 hover:bg-red-500/15 hover:border-red-400/50 hover:shadow-[0_0_18px_rgba(248,113,113,0.18)] transition-all duration-300 flex items-center gap-2"
            >
              <Trash2 class="w-4 h-4" />
              清空全部
            </button>
          </div>
        </div>
      </div>

      <div class="flex-1 overflow-y-auto p-4 md:p-6">
        <div class="max-w-6xl mx-auto">
          <!-- 自动清理规则提示（暗黑赛博风格，轻提示） -->
          <div class="archive-tip mb-4 flex items-start gap-2.5 px-4 py-2.5 rounded-xl border border-amber-400/15 bg-amber-500/[0.04] backdrop-blur-sm">
            <Star class="w-3.5 h-3.5 text-amber-300/80 flex-shrink-0 mt-0.5" />
            <p class="text-xs text-amber-200/75 leading-relaxed">
              <span class="hidden md:inline">普通历史记录会自动清理；重要内容请点击星标收藏。</span>
              <span class="md:hidden">历史会自动清理，重要记录请收藏。</span>
              收藏夹最多保留 <span class="text-amber-300 font-medium">10 条</span>。
            </p>
          </div>

          <div v-if="isLoading" class="flex items-center justify-center h-64">
            <Loader2 class="w-8 h-8 text-purple-400 animate-spin" />
          </div>

          <div v-else-if="loadFailed" class="archive-empty" role="alert">
            <History :size="32" /><h2>暂时无法加载历史记录</h2>
            <button @click="loadHistory">重新加载</button>
          </div>
          <div v-else-if="filteredRecords.length === 0" class="archive-empty">
            <component :is="filterSaved === 'saved' ? Star : History" class="w-12 h-12 text-gray-600 mb-4" />
            <template v-if="searchQuery.trim() || filterCategory !== 'all'">
              <h2>没有匹配的记录</h2>
              <p>换个关键词，或清除搜索和类型筛选。</p>
              <button @click="searchQuery = ''; filterCategory = 'all'">清除筛选</button>
            </template>
            <template v-else-if="filterSaved === 'saved'">
              <h2>还没有收藏</h2>
              <p>在记录卡片上点亮星标，方便下次继续查看。</p>
              <button @click="filterSaved = 'all'">查看全部记录</button>
            </template>
            <template v-else>
              <h2>暂无历史记录</h2>
              <p>完成简历诊断、模拟面试或职业规划后，可在这里查看已保存的内容。</p>
              <div class="archive-links">
                <RouterLink to="/resume-diagnosis">简历诊断 ↗</RouterLink>
                <RouterLink to="/interview">模拟面试 ↗</RouterLink>
                <RouterLink to="/career-planning">职业规划 ↗</RouterLink>
              </div>
            </template>
          </div>

          <div v-else v-auto-animate class="reading-list grid grid-cols-1 gap-4">
            <div
              v-for="record in filteredRecords"
              :key="record.id"
              tabindex="0" @keydown.enter.self="goToRecord(record)" @click="goToRecord(record)"
              :class="{ unfolded: expanded === record.id }" class="archive-entry group relative overflow-hidden bg-[#151520]/60 backdrop-blur-2xl border border-white/5 rounded-2xl p-5 pb-14 cursor-pointer transition-all duration-300 hover:-translate-y-1 hover:border-purple-500/30 hover:shadow-[0_0_20px_rgba(168,85,247,0.1)]"
            >
              <div class="flex items-center justify-between mb-3">
                <div class="flex items-center gap-2 min-w-0">
                  <component :is="getCategoryIcon(record)" class="w-4 h-4 flex-shrink-0" :class="getCategoryColor(record).split(' ')[0]" />
                  <span class="text-xs px-2 py-0.5 rounded-full border truncate font-bold" :class="getCategoryColor(record)">{{ getCategoryLabel(record) }}</span>
                </div>
                <span class="text-[10px] text-gray-600 flex-shrink-0 ml-2">{{ record.created_at }}</span>
              </div>
              <p class="record-query text-sm text-gray-300 line-clamp-2 mb-2">{{ record.user_input || '无输入记录' }}</p>
              <p v-if="record.ai_result" class="record-response text-xs text-gray-500 line-clamp-2">{{ record.ai_result.length > 100 ? record.ai_result.slice(0, 100) + '…' : record.ai_result }}</p>
              <div v-if="Object.keys(parseScores(record.scores)).length" class="mt-3 flex flex-wrap gap-1">
                <span v-for="(value, key) in parseScores(record.scores)" :key="key" class="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-gray-400">
                  {{ key }}: {{ value }}
                </span>
              </div>

              <div class="record-actions">
                <button class="read-more" :aria-expanded="expanded === record.id" @click.stop="expanded = expanded === record.id ? null : record.id">{{expanded === record.id ? '收起全文' : '展开全文'}}</button>
                <button class="open-original" @click.stop="goToRecord(record)">打开原记录 ↗</button>
                <button
                  @click.stop="toggleSaveRecord(record)"
                  :disabled="busyRecordIds.has(record.id)"
                  class="w-9 h-9 rounded-full border backdrop-blur flex items-center justify-center transition-all duration-300"
                  :class="record.is_saved
                    ? 'border-amber-300/50 bg-amber-400/10 text-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.22)]'
                    : 'border-white/10 bg-black/20 text-gray-500 hover:text-amber-300 hover:border-amber-300/40 hover:bg-amber-400/10'"
                  :aria-pressed="Boolean(record.is_saved)" title="保存/取消保存"
                >
                  <Star class="w-4 h-4" :fill="record.is_saved ? 'currentColor' : 'none'" />
                </button>
                <button
                  @click.stop="deleteHistoryRecord(record)"
                  :disabled="busyRecordIds.has(record.id)"
                  class="w-9 h-9 rounded-full border border-white/10 bg-black/20 text-gray-500 backdrop-blur flex items-center justify-center hover:text-red-300 hover:border-red-400/40 hover:bg-red-500/10 hover:shadow-[0_0_16px_rgba(248,113,113,0.18)] transition-all duration-300"
                  title="删除记录"
                >
                  <Trash2 class="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showClearConfirm" class="fixed inset-0 z-50 flex items-center justify-center px-4">
      <div class="absolute inset-0 bg-black/70 backdrop-blur-sm" @click="showClearConfirm = false"></div>
      <div class="relative w-full max-w-md rounded-2xl border border-red-400/25 bg-[#101018]/90 backdrop-blur-2xl p-6 shadow-[0_0_40px_rgba(248,113,113,0.12)]">
        <button @click="showClearConfirm = false" class="absolute right-4 top-4 text-gray-500 hover:text-white transition-colors">
          <X class="w-4 h-4" />
        </button>
        <div class="w-12 h-12 rounded-xl bg-red-500/10 border border-red-400/20 flex items-center justify-center mb-4">
          <Trash2 class="w-6 h-6 text-red-300" />
        </div>
        <h2 class="text-lg font-bold text-white mb-2">确定要清空所有历史记录吗？</h2>
        <p class="text-sm text-gray-400 mb-6">此操作不可恢复。</p>
        <div class="flex gap-3">
          <button @click="showClearConfirm = false" class="flex-1 py-2.5 rounded-xl border border-white/10 text-gray-300 hover:bg-white/5 transition-all duration-300">取消</button>
          <button
            @click="clearAllHistory"
            :disabled="isClearing"
            class="flex-1 py-2.5 rounded-xl bg-red-500/15 border border-red-400/30 text-red-200 hover:bg-red-500/25 hover:shadow-[0_0_18px_rgba(248,113,113,0.2)] transition-all duration-300 flex items-center justify-center gap-2"
          >
            <Loader2 v-if="isClearing" class="w-4 h-4 animate-spin" />
            确认清空
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.animate-pulse-slow { animation: pulse-slow 8s ease-in-out infinite; }
.animate-pulse-slower { animation: pulse-slow 8s ease-in-out infinite; animation-delay: -4s; }
@keyframes pulse-slow { 0%, 100% { transform: scale(1); opacity: 0.5; } 50% { transform: scale(1.1); opacity: 1; } }
.line-clamp-2 { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
</style>

<style src="./workflow.css"></style>
