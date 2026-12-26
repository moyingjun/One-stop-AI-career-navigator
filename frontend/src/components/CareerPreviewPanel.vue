<script setup>
import { vReviewDialog } from './reviewDialog.js'
/**
 * CareerPreviewPanel.vue — 职业规划快速预览浮窗（v2，支持上一条/下一条翻阅）
 *
 * 右侧滑入浮窗，展示职业规划记录概要。
 *
 * Props 契约：
 *   - visible:      Boolean
 *   - records:      Array  — 职业规划记录列表
 *   - initialIndex: Number — 初始定位的记录索引
 *
 * 内部状态：
 *   - currentIndex: 当前展示的记录索引
 *   - currentRecord: computed，当前记录引用
 *
 * Emits:
 *   - close
 *   - go-full(recordId | null)
 */
import { ref, computed, watch } from 'vue'
import { X, Compass, ExternalLink, ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { marked } from 'marked'
import { formatRecordTime } from '@/utils/dateFormat.js'

const props = defineProps({
  visible: { type: Boolean, default: false },
  records: { type: Array, default: () => [] },
  initialIndex: { type: Number, default: 0 }
})

const emit = defineEmits(['close', 'go-full'])

const currentIndex = ref(0)

// 浮窗打开时，按 initialIndex 重置当前索引
watch(() => props.visible, (v) => {
  if (v) {
    const safeIdx = Math.max(0, Math.min(props.initialIndex || 0, (props.records?.length || 1) - 1))
    currentIndex.value = safeIdx
  }
})

watch(() => props.initialIndex, (idx) => {
  if (props.visible) {
    const safeIdx = Math.max(0, Math.min(idx || 0, (props.records?.length || 1) - 1))
    currentIndex.value = safeIdx
  }
})

const currentRecord = computed(() => props.records?.[currentIndex.value] || null)

const renderedContent = computed(() => {
  const rec = currentRecord.value
  if (!rec) return ''
  const raw = typeof rec.ai_result === 'string'
    ? rec.ai_result
    : (typeof rec.content === 'string' ? rec.content : '')
  if (!raw) return ''
  return marked.parse(raw.slice(0, 8000))
})

const recordTime = computed(() => formatRecordTime(currentRecord.value))

const totalCount = computed(() => props.records?.length || 0)
const canPrev = computed(() => currentIndex.value > 0)
const canNext = computed(() => currentIndex.value < totalCount.value - 1)

function goPrev() {
  if (canPrev.value) currentIndex.value -= 1
}

function goNext() {
  if (canNext.value) currentIndex.value += 1
}

function handleGoFull() {
  const rec = currentRecord.value
  emit('go-full', rec?.id || null)
}

const sheet = ref(null)
watch(currentIndex, () => sheet.value?.scrollTo(0,0))

</script>
<template>
<Teleport to="body">

<dialog v-if="visible" v-review-dialog class="review plan" aria-label="职业规划概要" @cancel.prevent="emit('close')" @keydown.esc.stop.prevent="emit('close')" @click.self="emit('close')" @keydown.left.prevent="goPrev" @keydown.right.prevent="goNext">
  <header><h2>职业规划概要</h2><button aria-label="关闭" @click="emit('close')"><X/></button></header>
  <nav><button :disabled="!canPrev" @click="goPrev">← 上一条</button><span aria-live="polite">{{totalCount?currentIndex+1:0}} / {{totalCount}}</span><button :disabled="!canNext" @click="goNext">下一条 →</button></nav>
  <div class="reading" ref="sheet" tabindex="0">
    <time>{{recordTime}}</time>
    <h3>{{currentRecord?.user_input || '职业规划'}}</h3>
    <article v-if="renderedContent" v-html="renderedContent"></article><p v-else class="notice">没有可预览的规划正文。</p>
  </div>
  <footer><button class="primary" :disabled="!currentRecord" @click="handleGoFull">查看完整规划页 ↗</button></footer>
</dialog>
</Teleport>
</template>
<style scoped src="./reviewDialog.css"></style>
<style scoped>

.plan nav{justify-content:space-between;background:#221e34}
.plan h3{font-size:21px;font-weight:600;margin:5px 0 22px}
article{color:#e1deed;line-height:1.9}
article :deep(:is(h1,h2,h3,h4)){margin:20px 0 6px;color:#cbb7ff;font-size:17px;font-weight:600}
article :deep(li){list-style:disc;margin-left:20px}
article :deep(ol>li){list-style:decimal}
article :deep(pre),article :deep(table){display:block;overflow:auto}
footer{justify-content:flex-end}

</style>
