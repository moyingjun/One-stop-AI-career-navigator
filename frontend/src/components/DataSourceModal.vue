<script setup>
import { vReviewDialog } from './reviewDialog.js'
/**
 * DataSourceModal.vue — 数据面板设置弹窗
 *
 * 接受由父组件（Dashboard）已按 activeTab 过滤的 records 数组，
 * 不再自行从 historyRecords 过滤，避免数据源错位。
 *
 * Props 契约（v2，2026-05 重构）：
 *   - records:    Array — 已过滤好的最近 10 条记录
 *   - activeType: 'resume' | 'interview' | 'career'
 *   - visible:    Boolean
 *
 * 选择记录后只 emit('select', record)，父组件统一处理 radar 切换 / 浮窗打开。
 */
import { computed, ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import { useUserStore } from '@/stores/userStore.js'
import { formatRecordTime } from '@/utils/dateFormat.js'
import { safeParseScores, hasAssessment, RESUME_INDICATORS, INTERVIEW_INDICATORS } from '@/utils/radarMapping.js'

const props = defineProps({
  visible: { type: Boolean, default: false },
  records: { type: Array, default: () => [] },
  activeType: { type: String, default: 'resume' }
})

const emit = defineEmits(['close', 'select'])

const userStore = useUserStore()

// ── 当前 type 的标签文案 ─────────────────────────────────
const typeLabel = computed(() => {
  if (props.activeType === 'resume') return '简历诊断'
  if (props.activeType === 'interview') return '模拟面试'
  if (props.activeType === 'career') return '职业规划'
  return '历史记录'
})


const query = ref('')
watch(() => props.visible, () => { query.value = '' })
const dimensions = computed(() => props.activeType === 'resume' ? RESUME_INDICATORS : INTERVIEW_INDICATORS)
const planning = computed(() => props.activeType === 'career')
const summary = record => String(record.user_input || record.ai_result || '暂无摘要').trim()
const matches = computed(() => props.records.filter(r => summary(r).toLowerCase().includes(query.value.trim().toLowerCase())))
function score(record, dimension) {
  const parsed = safeParseScores(record.scores)
  return hasAssessment(parsed, [dimension]) ? parsed[dimension.key] : '—'
}
function usable(record) {
  return record.id != null && (planning.value || hasAssessment(record.scores, dimensions.value))
}

</script>
<template>
<Teleport to="body">

<dialog v-if="visible" v-review-dialog class="review sources" aria-label="数据面板设置" @cancel.prevent="emit('close')" @keydown.esc.stop.prevent="emit('close')" @click.self="emit('close')">
  <header><div><h2>数据面板设置</h2><small>{{typeLabel}} · {{planning?'选择记录阅读规划':'选择用于雷达图的评估记录'}}</small></div>
    <button aria-label="关闭" @click="emit('close')"><X/></button>
  </header>
  <nav v-if="records.length"><input type="search" aria-label="查找记录" placeholder="搜索记录摘要" v-model="query"><small aria-live="polite">{{matches.length}} 条</small></nav>
  <div class="reading">
    <p class="notice" v-if="!records.length">当前没有可显示的{{typeLabel}}记录。<br>请确认历史档案中已有{{planning?'规划':'评分'}}，或稍后重新打开工作台。</p>
    <div class="notice" v-else-if="!matches.length">没有找到匹配记录　<button @click="query=''">清空搜索</button></div>
    <article v-for="record in matches" :key="record.id">
      <time>{{formatRecordTime(record)}}</time>
      <h3>{{summary(record)}}</h3>
      <dl v-if="!planning && usable(record)">
        <div v-for="d in dimensions" :key="d.key"><dt>{{d.name}}</dt><dd>{{score(record,d)}}</dd></div>
      </dl>
      <button class="primary" :disabled="!usable(record)" @click="emit('select',record)">{{planning?'预览规划':usable(record)?'使用这次评分':'暂无有效评分'}}</button>
      <small v-if="userStore.activeDataSourceId===record.id">已标记</small>
    </article>
  </div>
</dialog>
</Teleport>
</template>
<style scoped src="./reviewDialog.css"></style>
<style scoped>

.sources nav{padding-bottom:0}
article{border-top:1px solid #423c54;padding:18px 0}
article:first-child{border:none;padding-top:0}
h3{font-size:18px;margin:5px 0 14px;font-weight:600;max-height:8em;overflow:auto}
dl{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;padding:16px;background:#12121f;border-radius:12px;margin-bottom:18px}
dt{font-size:13px;color:#c1bad5}dd{font-size:21px;color:#c6b0ff;font-weight:600}
article small{margin-left:12px}
@media(max-width:450px){dl{grid-template-columns:1fr 1fr}}

</style>
