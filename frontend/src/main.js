import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { getApiBase, isNativeShell, applyAppViewport, applyFormViewport } from './utils/native'

// 原生壳（iOS 等）里：已配置服务器则使用桌面宽度布局；未配置则先显示连接页面
if (isNativeShell()) {
  document.documentElement.classList.add('native-shell')
  if (getApiBase()) {
    applyAppViewport()
  } else {
    applyFormViewport()
  }
}

const app = createApp(App)

app.use(router)

app.mount('#app')
