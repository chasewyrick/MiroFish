<template>
  <!-- 原生应用（iOS）首次启动且尚未配置后端地址时，先显示服务器连接页面 -->
  <ServerSetup v-if="needsServer" mode="gate" />
  <template v-else>
    <router-view />
    <button
      v-if="native"
      type="button"
      class="server-fab"
      aria-label="Server settings"
      title="Server settings"
      @click="showServerSettings = true"
    >
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="7" rx="2" />
        <rect x="3" y="13" width="18" height="7" rx="2" />
        <circle cx="7" cy="7.5" r="1" fill="currentColor" stroke="none" />
        <circle cx="7" cy="16.5" r="1" fill="currentColor" stroke="none" />
      </svg>
    </button>
    <ServerSetup v-if="showServerSettings" mode="modal" @close="showServerSettings = false" />
  </template>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import ServerSetup from './components/ServerSetup.vue'
import { discoverServer, getApiBase, isNativeShell, setApiBase, testServer } from './utils/native'

// 使用 Vue Router 来管理页面
const native = isNativeShell()
const needsServer = native && !getApiBase()
const showServerSettings = ref(false)

// 原生壳：如果之前保存的服务器地址已失效（例如电脑换了 IP），自动在后台探测其它已知地址并切换
onMounted(async () => {
  if (!native || needsServer) return
  const current = getApiBase()
  if (!current) return
  try {
    await testServer(current, 3500)
  } catch (e) {
    const found = await discoverServer(2800)
    if (found && found !== current) {
      setApiBase(found)
      window.location.reload()
    }
  }
})
</script>

<style>
/* 全局样式重置 */
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

#app {
  font-family: 'JetBrains Mono', 'Space Grotesk', 'Noto Sans SC', monospace;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  color: #000000;
  background-color: #ffffff;
}

/* 原生 iOS 壳：禁止长按选中造成的系统菜单干扰（输入框除外），去掉点击高亮 */
.native-shell {
  -webkit-tap-highlight-color: transparent;
  -webkit-text-size-adjust: 100%;
  text-size-adjust: 100%;
}
.native-shell input,
.native-shell textarea {
  -webkit-user-select: text;
  user-select: text;
}

/* 原生壳内，悬浮的服务器设置按钮 */
.server-fab {
  position: fixed;
  right: calc(14px + env(safe-area-inset-right));
  bottom: calc(14px + env(safe-area-inset-bottom));
  z-index: 8000;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(15, 15, 15, 0.82);
  color: #ffffff;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
  cursor: pointer;
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
}
.server-fab:active {
  background: #ff4500;
  border-color: #ff4500;
}

/* 滚动条样式 */
::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

::-webkit-scrollbar-track {
  background: #f1f1f1;
}

::-webkit-scrollbar-thumb {
  background: #000000;
}

::-webkit-scrollbar-thumb:hover {
  background: #333333;
}

/* 全局按钮样式 */
button {
  font-family: inherit;
}
</style>
