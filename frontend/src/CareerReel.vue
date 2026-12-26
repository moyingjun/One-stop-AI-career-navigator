<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { Pause, Play, ArrowUpRight } from 'lucide-vue-next'

defineProps({ inGuide: Boolean })
const scenes = [
  { id: 'resume', name: '简历诊断', detail: '对照目标岗位，找出项目经历中缺少的关键信息。' },
  { id: 'interview', name: '模拟面试', detail: '练习回答岗位问题，根据反馈补充判断依据。' },
  { id: 'pathway', name: '职业规划', detail: '从已有经验出发，梳理通往目标岗位的行动路径。' },
  { id: 'assistant', name: 'AI 职业助手', detail: '从简历到面试，规划你的下一步。' }
]
const frame = ref(null)
const active = ref(0)
const videos = []
const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
const paused = ref(motion.matches)
let visible = false
let observer
let attempt = 0

function sync() {
  const request = ++attempt
  videos.forEach((video, i) => {
    if (!video) return
    if (i !== active.value || paused.value || !visible || document.hidden) {
      video.pause()
      return
    }
    video.muted = true
    video.play().catch(() => {
      if (request === attempt) paused.value = true
    })
  })
}
function choose(index) {
  active.value = index
  const video = videos[index]
  if (video.currentTime || video.ended) video.currentTime = 0
  sync()
}
function advance(index) {
  if (index === active.value && !paused.value && visible && !document.hidden)
    choose((index + 1) % scenes.length)
}
function preference() {
  paused.value = motion.matches
  sync()
}
onMounted(() => {
  motion.addEventListener('change', preference)
  document.addEventListener('visibilitychange', sync)
  observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    sync()
  })
  observer.observe(frame.value)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  motion.removeEventListener('change', preference)
  document.removeEventListener('visibilitychange', sync)
  visible = false
  sync()
})
</script>

<template>
  <section ref="frame" class="reel" aria-label="职业助手功能演示" aria-roledescription="轮播">
    <div class="rail">
      <span>功能演示　/　0{{ active + 1 }}　—　04</span>
      <button type="button" :aria-label="paused ? '播放轮播' : '暂停轮播'" @click="paused = !paused; sync()">
        <component :is="paused ? Play : Pause" :size="16" />
      </button>
    </div>
    <h2>{{ scenes[active].name }}</h2>
    <div class="cinema">
      <video v-for="(scene, i) in scenes" :key="scene.id" v-show="i === active"
        :ref="el => videos[i] = el" :src="'/career-' + scene.id + '.mp4'"
        :poster="'/career-' + scene.id + '.jpg'" :aria-label="scene.name + '概念动画'"
        :preload="i === active || (!paused && i === (active + 1) % scenes.length) ? 'auto' : 'none'"
        muted playsinline @ended="advance(i)" />
    </div>
    <div class="caption">
      <template v-if="active === 3">
        <RouterLink :to="inGuide ? '/' : '/guide'">{{ inGuide ? '返回首页' : '查看导览' }}</RouterLink>
        <RouterLink class="enter" to="/auth">登录体验 <ArrowUpRight :size="16" /></RouterLink>
      </template>
      <p v-else>{{ scenes[active].detail }}</p>
    </div>
    <div class="selectors">
      <button v-for="(scene,i) in scenes" :key="scene.id" type="button"
        :aria-current="active === i ? 'true' : undefined" @click="choose(i)">
        {{ ['简历','面试','规划','助手'][i] }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.reel {
  background: #04050e;
  color: #f6f4ff;
  border: 1px solid #9486ec54;
  box-shadow: 0 22px 72px #32147250, inset 0 0 44px #4831ab1c;
  border-radius: 24px;
  width: 100%;
  max-width: 650px;
  margin: auto;
  display: flex;
  flex-direction: column;
  justify-content: space-evenly;
  aspect-ratio: 1;
  overflow: hidden;
  text-align: center;
}
.rail,.caption,.selectors,.enter {display:flex;align-items:center}
.rail {justify-content:space-between;padding:10px 5% 0;color:#b9b2e7;font-size:12px;letter-spacing:.08em}
.rail button {width:40px;height:40px;display:grid;place-items:center;border:1px solid #aaa1ff42;border-radius:50%}
.reel h2 {font-size:clamp(23px,2.2vw,34px);font-weight:600;line-height:1.4;letter-spacing:.04em}
.cinema {width:100%;aspect-ratio:16/9;mask-image:linear-gradient(transparent,#000 9% 94%,transparent)}
.cinema video {width:100%;height:100%;object-fit:contain}
.caption {min-height:60px;justify-content:center;gap:22px;padding:0 6%;font-size:clamp(14px,1.1vw,17px);color:#d5d4ef;line-height:1.65}
.enter {gap:6px;padding:9px 17px;border-radius:24px;background:#693ddc;color:white}
.selectors {margin:6px 6% 12px;gap:8px}
.selectors button {flex:1;border-top:2px solid #272443;color:#abaaca;font-size:14px;min-height:44px}
.selectors button[aria-current] {border-color:#b294ff;color:white;background:linear-gradient(#7c4dff23,transparent)}
.reel button:hover,.reel a:hover {color:#fff;background-color:#7653dc66}
.reel :focus-visible {outline:2px solid #8eefff;outline-offset:2px}
@media(max-width:520px){.reel{aspect-ratio:auto}.caption{padding:0 5%}.selectors{margin-bottom:5px}}
</style>
