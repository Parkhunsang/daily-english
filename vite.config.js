import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  base: command === 'serve' ? '/' : '/daily-english/',
  assetsInclude: ['**/*.lottie'],
  optimizeDeps: {
    include: ['@lottiefiles/dotlottie-react', '@lottiefiles/dotlottie-web']
  },
  plugins: [
    react(),
    basicSsl()
  ],
  server: {
    https: true,
    host: true,
    port: 5173
  }
}))
