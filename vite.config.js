import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import yaml from '@modyfi/vite-plugin-yaml'

// https://vite.dev/config/
export default defineConfig({
  // Import the home-assistant/*.yaml specs (outside src) as JS objects.
  plugins: [vue(), vueJsx(), yaml()],
  server: {
    port: 5173,
  },
})
