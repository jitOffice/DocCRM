<script setup lang="ts">
withDefaults(
  defineProps<{
    variant?: 'login' | 'register';
  }>(),
  {
    variant: 'login',
  },
);
</script>

<template>
  <section class="auth-brand" :class="`${variant}-brand`">
    <div class="auth-brand__inner">
      <header class="auth-brand__header">
        <div class="auth-brand__logo">
          <img
            :class="`${variant}-brand__mark`"
            src="/doccrm-logo.png"
            alt="DocCRM 标志"
            width="44"
            height="44"
          />
          <strong>DocCRM</strong>
          <span class="auth-brand__logo-divider" aria-hidden="true"></span>
          <span class="auth-brand__platform">智联客户平台</span>
        </div>

        <div class="auth-brand__intro">
          <h1>让客户资产与业务关系真正连接</h1>
          <p>客户 · 文档 · 图谱 · AI · 业务协同</p>
          <span class="auth-brand__accent" aria-hidden="true"></span>
        </div>
      </header>

      <div class="auth-brand__visual">
        <span class="auth-brand__visual-glow" aria-hidden="true"></span>
        <img
          src="/doccrm-login-hero.png"
          alt="DocCRM 客户全景工作台，展示 AI 工作台、文档资料、业务关系图谱、合同审批和服务工单"
          width="1752"
          height="897"
          decoding="async"
          fetchpriority="high"
        />
      </div>

      <div class="auth-brand__capabilities" aria-label="DocCRM 核心业务能力">
        <article class="auth-brand__capability">
          <span class="auth-brand__capability-icon" aria-hidden="true">
            <svg viewBox="0 0 48 48" fill="none">
              <path d="m5.5 18.2 8.2-7.1a5 5 0 0 1 5.5-.6l4.2 2.2 3.1-1.4a5 5 0 0 1 5.1.7l10.9 8.2-5.2 7.1-4.1-2.7-6.6 6.1a3.2 3.2 0 0 1-4.4-.1l-2.1-2-1.5.9a3 3 0 0 1-3.8-.5l-9.3-8.8Z" fill="currentColor" opacity=".13"/>
              <path d="m5.5 18.2 8.2-7.1a5 5 0 0 1 5.5-.6l4.2 2.2 3.1-1.4a5 5 0 0 1 5.1.7l10.9 8.2-5.2 7.1-4.1-2.7-6.6 6.1a3.2 3.2 0 0 1-4.4-.1l-2.1-2-1.5.9a3 3 0 0 1-3.8-.5l-9.3-8.8Z" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="m16.1 20.7 7.3 6.5a3.1 3.1 0 0 0 4.2-.1l4.5-4.2M21.4 16.8l-4.7 4.1M26.6 14.1l-4.3 3.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
            </svg>
          </span>
          <span class="auth-brand__capability-copy">
            <strong>客户经营</strong>
            <span>线索 · 商机 · 合同 · 回款</span>
          </span>
        </article>

        <article class="auth-brand__capability">
          <span class="auth-brand__capability-icon" aria-hidden="true">
            <svg viewBox="0 0 48 48" fill="none">
              <path d="m24 6 17 9-17 9-17-9 17-9Z" fill="currentColor" opacity=".16"/>
              <path d="m7 15 17 9 17-9M7 23l17 9 17-9M7 31l17 9 17-9" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="m24 6 17 9-17 9-17-9 17-9Z" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>
            </svg>
          </span>
          <span class="auth-brand__capability-copy">
            <strong>文档沉淀</strong>
            <span>资料管理 · 业务关联 · 知识积累</span>
          </span>
        </article>

        <article class="auth-brand__capability">
          <span class="auth-brand__capability-icon" aria-hidden="true">
            <svg viewBox="0 0 48 48" fill="none">
              <path d="M12 13.5 24 24l12-11M12 13.5 12 34M36 13 36 34M12 34l12-10 12 10" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" opacity=".82"/>
              <circle cx="12" cy="12" r="6" fill="currentColor"/>
              <circle cx="36" cy="12" r="6" fill="currentColor" opacity=".76"/>
              <circle cx="24" cy="24" r="6" fill="currentColor"/>
              <circle cx="12" cy="36" r="6" fill="currentColor" opacity=".76"/>
              <circle cx="36" cy="36" r="6" fill="currentColor"/>
              <circle cx="12" cy="12" r="2" fill="white"/>
              <circle cx="36" cy="12" r="2" fill="white"/>
              <circle cx="24" cy="24" r="2" fill="white"/>
              <circle cx="12" cy="36" r="2" fill="white"/>
              <circle cx="36" cy="36" r="2" fill="white"/>
            </svg>
          </span>
          <span class="auth-brand__capability-copy">
            <strong>关系洞察</strong>
            <span>客户图谱 · 业务关联分析</span>
          </span>
        </article>

        <article class="auth-brand__capability">
          <span class="auth-brand__capability-icon" aria-hidden="true">
            <svg viewBox="0 0 48 48" fill="none">
              <circle cx="18" cy="16" r="7" fill="currentColor" opacity=".2"/>
              <circle cx="18" cy="15" r="6" stroke="currentColor" stroke-width="2.4"/>
              <path d="M6.5 38c.8-7.2 5-11 11.5-11s10.7 3.8 11.5 11" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>
              <path d="M31 10.5a5.5 5.5 0 1 1-1.2 10.9M30.5 27c5.7.4 9.3 4 10 10" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" opacity=".78"/>
            </svg>
          </span>
          <span class="auth-brand__capability-copy">
            <strong>业务协同</strong>
            <span>任务 · 跟进 · 服务工单</span>
          </span>
        </article>
      </div>
    </div>

    <div class="auth-brand__waves" aria-hidden="true">
      <svg viewBox="0 0 1440 160" preserveAspectRatio="none">
        <path d="M0 58C205 17 378 94 604 72c236-23 364-65 571-29 102 18 179 26 265 18v99H0Z" fill="#c7e2ff" opacity=".72"/>
        <path d="M0 91c224-41 393 67 630 42 231-25 384-74 594-41 83 13 147 20 216 12v56H0Z" fill="#80baff" opacity=".7"/>
        <path d="M0 119c225-39 390 56 630 35 236-21 393-61 597-32 78 11 149 18 213 12v26H0Z" fill="#287ff0" opacity=".88"/>
      </svg>
    </div>
  </section>
</template>

<style scoped>
.auth-brand {
  position: relative;
  display: flex;
  box-sizing: border-box;
  min-width: 0;
  min-height: 100vh;
  align-items: stretch;
  justify-content: center;
  overflow: hidden;
  padding: clamp(28px, 3vw, 44px) clamp(32px, 5.2vw, 84px) 112px;
  color: #12356b;
  background:
    radial-gradient(ellipse at 76% 24%, rgba(75, 158, 255, 0.24), transparent 38%),
    radial-gradient(ellipse at 16% 74%, rgba(104, 184, 255, 0.2), transparent 36%),
    linear-gradient(142deg, #f5faff 0%, #edf6ff 48%, #e5f1ff 100%);
}

.auth-brand::before,
.auth-brand::after {
  position: absolute;
  z-index: 0;
  width: 420px;
  height: 420px;
  pointer-events: none;
  content: '';
  border: 1px solid rgba(56, 139, 239, 0.1);
  border-radius: 50%;
}

.auth-brand::before {
  top: -270px;
  right: -150px;
}

.auth-brand::after {
  bottom: -310px;
  left: -180px;
}

.auth-brand__inner {
  position: relative;
  z-index: 2;
  display: flex;
  width: 100%;
  max-width: 1440px;
  min-width: 0;
  min-height: calc(100vh - 156px);
  flex-direction: column;
  gap: clamp(8px, 1.2vh, 16px);
  margin: 0 auto;
}

.auth-brand__header {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: clamp(16px, 1.8vh, 24px);
}

.auth-brand__logo {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 44px;
}

.auth-brand__logo img {
  display: block;
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  object-fit: contain;
  border-radius: 10px;
  filter: drop-shadow(0 5px 12px rgba(23, 105, 224, 0.12));
}

.auth-brand__logo strong {
  color: #10346d;
  font-size: clamp(20px, 1.7vw, 25px);
  font-weight: 780;
  letter-spacing: -0.3px;
}

.auth-brand__logo-divider {
  width: 1px;
  height: 25px;
  margin: 0 5px;
  background: rgba(76, 112, 160, 0.22);
}

.auth-brand__platform {
  color: #687e9c;
  font-size: clamp(14px, 1.35vw, 19px);
  font-weight: 650;
  letter-spacing: 2px;
}

.auth-brand__intro h1 {
  margin: 0;
  color: #102f63;
  font-size: clamp(27px, 2.55vw, 40px);
  font-weight: 780;
  line-height: 1.22;
  letter-spacing: 0.2px;
}

.auth-brand__intro p {
  margin: 10px 0 0;
  color: #667c9b;
  font-size: clamp(14px, 1.2vw, 18px);
  font-weight: 600;
  letter-spacing: 1.5px;
}

.auth-brand__accent {
  display: block;
  width: 76px;
  height: 6px;
  margin-top: 18px;
  background: linear-gradient(90deg, #1769e0 0%, #168ce6 100%);
  border-radius: 99px;
  box-shadow: 0 4px 12px rgba(23, 105, 224, 0.2);
}

.auth-brand__visual {
  position: relative;
  isolation: isolate;
  display: flex;
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  min-height: 0;
  align-items: center;
  justify-content: center;
  margin: -8px -16px -4px;
}

.auth-brand__visual::before {
  position: absolute;
  z-index: 0;
  inset: 5% 2%;
  pointer-events: none;
  content: '';
  background:
    radial-gradient(ellipse at 50% 48%, rgba(255, 255, 255, 0.72) 0%, rgba(206, 229, 255, 0.42) 42%, rgba(132, 190, 255, 0.12) 68%, transparent 84%);
}

.auth-brand__visual-glow {
  position: absolute;
  z-index: 0;
  inset: 8% 4%;
  pointer-events: none;
  background:
    radial-gradient(ellipse at 50% 48%, rgba(255, 255, 255, 0.7) 0%, rgba(177, 215, 255, 0.3) 43%, rgba(93, 166, 255, 0.08) 67%, transparent 82%);
  filter: blur(24px);
}

.auth-brand__visual img {
  position: relative;
  z-index: 1;
  display: block;
  width: 100%;
  max-width: 1180px;
  max-height: min(54vh, 560px);
  height: auto;
  object-fit: contain;
  background: transparent;
  mix-blend-mode: normal;
  filter: drop-shadow(0 18px 28px rgba(35, 112, 210, 0.12));
}

.auth-brand__capabilities {
  position: relative;
  z-index: 3;
  display: grid;
  flex: 0 0 auto;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  align-items: center;
  width: 100%;
  min-width: 0;
  padding: 2px 0 0;
}

.auth-brand__capability {
  position: relative;
  display: flex;
  min-width: 0;
  align-items: center;
  gap: clamp(7px, 0.8vw, 12px);
  padding: 8px clamp(6px, 0.8vw, 12px);
}

.auth-brand__capability + .auth-brand__capability {
  border-left: 1px solid rgba(63, 127, 203, 0.16);
}

.auth-brand__capability-icon {
  display: grid;
  width: clamp(32px, 2.8vw, 42px);
  height: clamp(32px, 2.8vw, 42px);
  flex: 0 0 clamp(32px, 2.8vw, 42px);
  place-items: center;
  color: #1679ed;
  filter: drop-shadow(0 5px 9px rgba(35, 123, 230, 0.16));
}

.auth-brand__capability-icon svg {
  display: block;
  width: 100%;
  height: 100%;
}

.auth-brand__capability-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
}

.auth-brand__capability-copy strong {
  color: #12356b;
  font-size: clamp(14px, 1.35vw, 19px);
  font-weight: 760;
  line-height: 1.2;
  white-space: nowrap;
}

.auth-brand__capability-copy span {
  color: #6b7f9b;
  font-size: clamp(10px, 0.78vw, 12px);
  font-weight: 500;
  line-height: 1.35;
  white-space: normal;
}

.auth-brand__waves {
  position: absolute;
  z-index: 1;
  right: 0;
  bottom: 0;
  left: 0;
  height: 132px;
  overflow: hidden;
  pointer-events: none;
}

.auth-brand__waves svg {
  display: block;
  width: 100%;
  height: 100%;
}

@media (max-width: 1280px) and (min-width: 901px) {
  .auth-brand {
    padding: 28px 28px 108px;
  }

  .auth-brand__inner {
    min-height: calc(100vh - 136px);
    gap: 8px;
  }

  .auth-brand__header {
    gap: 13px;
  }

  .auth-brand__logo img {
    width: 40px;
    height: 40px;
    flex-basis: 40px;
  }

  .auth-brand__intro h1 {
    font-size: clamp(24px, 2.6vw, 32px);
  }

  .auth-brand__visual {
    margin-inline: -8px;
  }

  .auth-brand__visual img {
    max-height: min(42vh, 420px);
  }

  .auth-brand__capabilities {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 2px 0;
  }

  .auth-brand__capability {
    padding: 6px 8px;
  }

  .auth-brand__capability:nth-child(3) {
    border-left: 0;
  }

  .auth-brand__capability:nth-child(n + 3) {
    border-top: 1px solid rgba(63, 127, 203, 0.12);
  }

  .auth-brand__capability-copy strong {
    font-size: 15px;
  }

  .auth-brand__capability-copy span {
    font-size: 11px;
  }

  .auth-brand__waves {
    height: 100px;
  }
}

@media (max-width: 900px) {
  .auth-brand {
    min-height: auto;
    padding: 22px 20px 22px;
  }

  .auth-brand__inner {
    min-height: 0;
    gap: 8px;
  }

  .auth-brand__header {
    gap: 12px;
  }

  .auth-brand__logo {
    min-height: 36px;
    gap: 9px;
  }

  .auth-brand__logo img {
    width: 36px;
    height: 36px;
    flex-basis: 36px;
  }

  .auth-brand__logo strong {
    font-size: 19px;
  }

  .auth-brand__logo-divider {
    height: 20px;
    margin: 0 2px;
  }

  .auth-brand__platform {
    font-size: 13px;
    letter-spacing: 1px;
  }

  .auth-brand__intro h1 {
    font-size: clamp(21px, 4.8vw, 28px);
  }

  .auth-brand__intro p {
    margin-top: 6px;
    font-size: 12px;
    letter-spacing: 0.8px;
  }

  .auth-brand__accent {
    width: 48px;
    height: 4px;
    margin-top: 10px;
  }

  .auth-brand__visual {
    flex: 0 0 auto;
    min-height: clamp(150px, 38vw, 240px);
    margin: -4px -8px 0;
  }

  .auth-brand__visual img {
    width: 100%;
    max-height: clamp(150px, 38vw, 240px);
  }

  .auth-brand__capabilities {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 2px 0;
    padding-top: 2px;
  }

  .auth-brand__capability {
    gap: 8px;
    padding: 8px 6px;
  }

  .auth-brand__capability:nth-child(3) {
    border-left: 0;
  }

  .auth-brand__capability:nth-child(n + 3) {
    border-top: 1px solid rgba(63, 127, 203, 0.12);
  }

  .auth-brand__capability-icon {
    width: 30px;
    height: 30px;
    flex-basis: 30px;
  }

  .auth-brand__capability-copy {
    gap: 3px;
  }

  .auth-brand__capability-copy strong {
    font-size: 13px;
  }

  .auth-brand__capability-copy span {
    font-size: 10px;
  }

  .auth-brand__waves {
    height: 64px;
  }
}
</style>
