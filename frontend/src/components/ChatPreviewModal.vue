<script setup>
import { vReviewDialog } from './reviewDialog.js'
/**
 * ChatPreviewModal.vue — Agent 对话历史预览弹窗
 *
 * 功能：
 *   - 接收 visible 和 recordId props
 *   - visible 变为 true 且 recordId 为正整数时自动 fetch /api/history/{recordId}
 *   - 渲染气泡对话列表（用户消息右对齐紫色，AI 消息左对齐深色）
 *   - "✨ 载入上下文并继续对话"按钮：emit load-context 并 emit close
 *   - fetch 失败时显示错误消息 + 重试按钮 + 关闭按钮，不向父组件传播错误
 *   - chat_history 为空时显示空状态提示
 *
 * Requirements: 13.1, 13.2, 13.3, 13.4, 13.7, 13.8
 */

import { ref, watch, computed, nextTick } from 'vue'
import { getAuthHeaders } from '@/services/authService.js'
import { Loader2, X, MessageSquare, RefreshCw, Sparkles } from 'lucide-vue-next'

// ─────────────────────────────────────────────
// Props & Emits
// ─────────────────────────────────────────────

const props = defineProps({
  /** 控制弹窗显示/隐藏 */
  visible: {
    type: Boolean,
    required: true
  },
  /** 要预览的历史记录 ID（正整数） */
  recordId: {
    type: Number,
    default: null
  }
})

const emit = defineEmits(['close', 'load-context'])

// ─────────────────────────────────────────────
// 内部状态
// ─────────────────────────────────────────────

/** 从 API 加载的对话历史消息列表 */
const chatHistory = ref([])

/** 加载状态指示器 */
const isLoading = ref(false)

/** 错误提示文字（空字符串表示无错误） */
const errorMessage = ref('')

// ─────────────────────────────────────────────
// API 基础路径
// ─────────────────────────────────────────────

const isLocalDev = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
const API_BASE_URL = isLocalDev ? 'http://127.0.0.1:8000/api' : '/api'

// ─────────────────────────────────────────────
// 核心方法
// ─────────────────────────────────────────────

/**
 * 从后端拉取指定 recordId 的历史记录，解析 chat_history 字段。
 * 失败时设置 errorMessage，不向父组件抛出异常（Requirements 13.7）。
 *
 * @param {number} id - 历史记录 ID（正整数）
 */
let requestId = 0
async function fetchChatHistory(id) {
  const current = ++requestId
  isLoading.value = true
  errorMessage.value = ''
  chatHistory.value = []

  try {
    const response = await fetch(`${API_BASE_URL}/history/${id}`, {
      headers: { ...getAuthHeaders() }
    })

    if (current !== requestId) return
    if (!response.ok) {
      // HTTP 错误：显示错误消息，不抛出（Requirements 13.7）
      let detail = `请求失败（HTTP ${response.status}）`
      try {
        const body = await response.json()
        if (body && body.detail) detail = body.detail
      } catch {
        // 响应体非 JSON，保留默认 detail
      }
      if (current === requestId) errorMessage.value = detail
      return
    }

    const record = await response.json()
    if (current !== requestId) return

    // 解析 chat_history（后端可能返回 JSON 字符串或数组）
    let history = record.chat_history
    if (typeof history === 'string') {
      try {
        history = JSON.parse(history)
      } catch {
        errorMessage.value = '对话记录格式异常，请重试。'
        return
      }
    }

    if (history != null && (!Array.isArray(history) || history.some(m => !m || typeof m.content !== 'string'))) {
      errorMessage.value = '对话记录格式异常，请重试。'
      return
    }
    chatHistory.value = history || []
  } catch (networkError) {
    if (current !== requestId) return
    // 网络层错误（断网、CORS 等）：显示错误消息，不向父组件传播（Requirements 13.7）
    errorMessage.value = '网络连接失败，请检查网络后重试'
    console.error('ChatPreviewModal: fetch 失败', networkError)
  } finally {
    if (current === requestId) isLoading.value = false
  }
}

/**
 * 重试：重新触发 fetch（Requirements 13.7）
 */
function handleRetry() {
  if (props.recordId && props.recordId > 0) {
    fetchChatHistory(props.recordId)
  }
}

/**
 * 点击"✨ 载入上下文并继续对话"按钮：
 * emit load-context 携带消息列表和 recordId，然后 emit close（Requirements 13.4）
 */
function handleLoadContext() {
  emit('load-context', {
    messages: chatHistory.value,
    recordId: props.recordId
  })
  emit('close')
}

/**
 * 关闭弹窗：emit close（Requirements 13.6）
 */
function handleClose() {
  emit('close')
}

// ─────────────────────────────────────────────
// 响应式监听：visible + recordId 变化时自动 fetch
// ─────────────────────────────────────────────

/**
 * 当 visible 变为 true 且 recordId 为正整数时，自动触发 fetch（Requirements 13.2）
 */
watch(
  () => [props.visible, props.recordId],
  ([newVisible, newRecordId]) => {
    if (newVisible && typeof newRecordId === 'number' && newRecordId > 0) {
      fetchChatHistory(newRecordId)
    } else if (!newVisible) {
      requestId++
      // 弹窗关闭时重置内部状态，避免下次打开时闪现旧数据
      chatHistory.value = []
      errorMessage.value = ''
      isLoading.value = false
    }
  },
  { immediate: true }
)

const search = ref('')
const cursor = ref(0)
const transcript = ref(null)
const hits = computed(() => search.value.trim() ? chatHistory.value.flatMap((m,i) =>
  String(m.content || '').toLowerCase().includes(search.value.trim().toLowerCase()) ? [i] : []) : [])
watch(() => props.visible, () => { search.value = '' })
watch(hits, () => move(0))
async function move(step) {
  cursor.value = step && hits.value.length ? (cursor.value + step + hits.value.length) % hits.value.length : 0
  await nextTick()
  transcript.value?.querySelector('.hit')?.scrollIntoView({block:'center'})
}

</script>
<template>
<Teleport to="body">

<dialog v-if="visible" v-review-dialog class="review chats" aria-label="对话历史预览" @cancel.prevent="handleClose" @keydown.esc.stop.prevent="handleClose" @click.self="handleClose">
  <header><div><h2>对话历史预览</h2><small v-if="chatHistory.length">{{chatHistory.length}} 条消息 · 按对话顺序</small></div><button aria-label="关闭" @click="handleClose"><X/></button></header>
  <nav v-if="chatHistory.length"><input type="search" v-model="search" aria-label="查找对话" placeholder="在对话中查找" @keydown.enter.prevent="move($event.shiftKey?-1:1)">
    <template v-if="search.trim()"><small aria-live="polite">{{hits.length?cursor+1:0}} / {{hits.length}}</small>
    <button aria-label="上一处" :disabled="!hits.length" @click="move(-1)">↑</button><button aria-label="下一处" :disabled="!hits.length" @click="move(1)">↓</button></template>
  </nav>
  <div class="reading" ref="transcript">
    <p v-if="isLoading" class="notice" role="status">正在读取对话…</p>
    <div v-else-if="errorMessage" class="notice" role="alert">{{errorMessage}}　<button @click="handleRetry">重试</button></div>
    <p class="notice" v-else-if="!chatHistory.length">该记录没有可预览的对话。</p>
    <article v-for="(message,i) in chatHistory" :key="i" :class="{mine:message.role==='user',hit:hits[cursor]===i}">
      <small>{{message.role==='user'?'你':'AI 助手'}}</small><p>{{message.content}}</p>
    </article>
  </div>
  <footer v-if="!isLoading && !errorMessage && chatHistory.length"><small>载入完整对话</small><button class="primary" @click="handleLoadContext">载入上下文并继续对话</button></footer>
</dialog>
</Teleport>
</template>
<style scoped src="./reviewDialog.css"></style>
<style scoped>

.chats nav{padding-bottom:0}
article{margin:0 0 16px;width:88%;padding:6px;border-radius:12px}
article p{white-space:pre-wrap;margin-top:4px}
article.mine{margin-left:auto;background:#34294e;padding:12px 16px}
article.mine small{color:#d3b7ff}
.hit{outline:2px solid #c3a8ff}
footer{justify-content:space-between}

</style>
