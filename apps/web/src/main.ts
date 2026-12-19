import { createApp } from 'vue';
import TDesign from 'tdesign-vue-next';
import 'tdesign-vue-next/es/style/index.css';
import '@/assets/styles/tokens.css';
import '@/assets/styles/global.css';
import App from './App.vue';
import { registerGlobalComponents } from './components/global';
import router from './router';
import { pinia } from './stores';
import { initializeAppearance } from '@/composables/useAppearance';

initializeAppearance();

const app = createApp(App);

app.use(pinia);
app.use(router);
app.use(TDesign);
registerGlobalComponents(app);

app.mount('#app');

import './assets/styles/crm.css';
