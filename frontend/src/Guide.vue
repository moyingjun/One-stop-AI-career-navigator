<script setup>
import {ref,onUnmounted} from 'vue'

import {Compass, FileUser, MonitorPlay, Signpost, ArrowRight, ArrowUpRight, X} from 'lucide-vue-next'
const stairs=Array.from({length:9},(_,i)=>{
  const x=475-55*1.31**i
  const y=208+94*(1.19**i-1)
  const edge=528-27*(1.32**i-1)
  const depth=i*1.65
  return {
    side:'M540 208V505H'+edge+'V'+y+'Z',
    front:'M'+x+' '+y+'H'+edge+'V505H'+x+'Z',
    top:'M'+x+' '+y+'H'+edge+'l'+(depth*2)+' '+(-depth)+'H'+(x+depth*5)+'Z'
  }
})

const tools=[
  [FileUser,'简历诊断','对照目标岗位，找出简历亮点和需要补充的经历。','/resume-diagnosis'],
  [MonitorPlay,'模拟面试','练习回答岗位问题，结合面试反馈改进表达。','/interview'],
  [Signpost,'职业规划','结合你的背景和目标，梳理职业路径和行动计划。','/career-planning']
]
const demo=ref(null), slide=ref(0)
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
function visibility(){
  if(document.hidden){
    clearTimeout(timer)
    demo.value?.querySelector('video')?.pause()
  }
}
document.addEventListener('visibilitychange',visibility)
onUnmounted(()=>document.removeEventListener('visibilitychange',visibility))
let timer
function select(i){
  clearTimeout(timer)
  slide.value=i
  if(!reduced.matches)
    timer=setTimeout(()=>select((i+1)%4),[7000,7000,4000,6000][i])
}
function pause(){ clearTimeout(timer) }
function stop(){clearTimeout(timer);slide.value=-1}
onUnmounted(stop)
</script>
<template>
<div class="atlas">
<header>
  <RouterLink class="brand" to="/" aria-label="返回首页"><Compass/> AI 职业导航</RouterLink>
  <nav><RouterLink class="back" to="/">首页</RouterLink><RouterLink to="/auth">登录</RouterLink> / <RouterLink class="primary" to="/auth#register">注册</RouterLink></nav>
</header>
<main>
<section>
  <div class="intro">
    <h1>重塑你的<br><strong>职业发展轨迹</strong></h1>
    <p>从优化简历、练习面试到制定职业规划，AI 陪你走好求职的每一步。</p>
    <nav><RouterLink class="primary" to="/auth">登录进入工作台 <ArrowUpRight/></RouterLink>
    <button @click="demo.showModal();select(0)">观看演示</button></nav>
  </div>
  <svg class="steps" viewBox="0 0 680 500" aria-hidden="true">
    <g stroke="var(--nav-grid)" stroke-width=".85" fill="none">
      <path v-for="i in 11" :key="i" :d="'M'+(475-44*i)+' '+(197-27*i)+'h'+(72*i)+'v'+(57*i)+'h-'+(72*i)+'Z'"/>
      <path v-for="i in 11" :key="'l'+i" :d="'M475 197L'+(i*96-280)+' -80 M475 197L-80 '+(i*95-250)+' M475 197L760 '+(i*75-225)"/>
    </g>
    <circle cx="475" cy="197" r="79" fill="white"/>
    <circle cx="475" cy="169" r="39" fill="#ff7200"/>
    <g v-for="(step,i) in stairs" :key="i">
      <path :d="step.side" fill="var(--nav-hover)"/>
      <path :d="step.front" fill="var(--nav-violet)"/>
      <path :d="step.top" fill="white"/>
    </g>
  </svg>
</section>
<div class="tasks">
  <RouterLink v-for="[icon,title,desc,url] in tools" :key="url" :to="url">
    <component :is="icon" :size="48" :stroke-width="1.6"/>
    <div><h2>{{title}}</h2><p>{{desc}}</p></div><ArrowRight/>
  </RouterLink>
</div>
</main>
<footer><span class="brand"><Compass/> AI 职业导航</span><span>© 2026 Moyingjun · 广东水利电力职业技术学院</span></footer>
<dialog ref="demo" @close="stop" aria-label="产品演示">
  <header>产品演示<button aria-label="关闭" @click="demo.close()"><X/></button></header>
  <video v-if="slide>=0 && slide<3" :key="slide" :src="'/career-demo-'+(slide+1)+'.mp4'" controls :autoplay="!reduced.matches" muted playsinline @pause="pause"/>
  <p v-else>选择下方编号，回看三段匿名功能演示</p>
  <nav><button v-for="i in 4" :key="i" :class="{primary:slide===i-1}" @click="select(i-1)">{{i}}</button></nav>
</dialog>
</div>
</template>
<style scoped>
.atlas{--accent:var(--nav-violet);--line:1px solid #d4dbe7;background:white;color:#0a1020;font-family:Inter,"Microsoft YaHei",sans-serif;min-height:100dvh;font-size:17px;display:flex;flex-direction:column}
main{margin:auto 0}
header,footer,nav,.brand,.primary{display:flex;align-items:center;gap:16px;font-weight:650}
header,footer{padding:20px 5%;justify-content:space-between;border-bottom:var(--line)}
.brand{font-size:23px;gap:9px;font-weight:800}
.brand svg,.tasks svg,strong,button:hover,a:hover{color:var(--accent)}
.brand svg{width:36px;height:36px}
.primary{background:var(--accent);color:white;border-radius:7px;padding:8px 20px}
.primary:hover{background:var(--nav-hover);color:white}
button{cursor:pointer}
section{position:relative;overflow:hidden;border-bottom:var(--line)}
.intro{position:relative;z-index:1;padding:6vw 5%;width:52%}
h1{font-size:6.25vw;font-weight:900;letter-spacing:-.045em;line-height:1.15}
.intro p{font-size:clamp(17px,1.55vw,24px);margin:2vw 0;line-height:1.75}
.intro .primary{padding:14px 30px;font-size:20px}
.intro nav{gap:20px;flex-wrap:wrap}
.steps{position:absolute;width:56%;bottom:0;right:-5%}
.tasks{display:grid;grid-template-columns:repeat(3,1fr);padding:2.4vw 0;border-bottom:var(--line)}
.tasks a{display:grid;padding:0 5vw;gap:16px}
.tasks a+a{border-left:var(--line)}
h2{font-size:26px;font-weight:bold;margin-bottom:6px}
.tasks p,footer{color:#475367;line-height:1.65}
footer,footer .brand{font-size:14px;font-weight:500;border:0}
dialog{margin:auto;width:min(92%,850px);border-radius:12px}
dialog::backdrop{background:#08122f99}
dialog nav,dialog p{justify-content:center;padding:14px;text-align:center}
dialog nav button{padding:8px 17px}
video{width:100%;max-height:68vh;background:black}
@media(max-width:760px){
header,footer{padding:16px 5%}
.brand{font-size:17px}
.brand svg{width:25px;height:25px}
nav{gap:9px;font-size:15px}
header .primary{padding:6px 13px}
.intro{width:100%;padding:8vw 7% 4vw}
h1{font-size:11vw}
.intro p{margin:17px 0;font-size:16px}
.intro .primary{font-size:16px;padding:10px 12px}
.steps{position:relative;width:100%;margin-top:-3%;right:0}
.tasks{display:block;padding:0 6%}
.tasks a{grid-template-columns:42px 1fr 20px;align-items:center;padding:22px 0;font-size:14px}
.tasks a+a{border:0;border-top:var(--line)}
.tasks svg:first-child{width:40px}
h2{font-size:20px}
footer{font-size:12px;flex-wrap:wrap}
}
@media(max-width:400px){header nav{gap:6px;font-size:14px}header .primary{padding:6px 9px}.brand{font-size:15px;gap:5px}}
</style>
