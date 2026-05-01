import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import apiPlugin from './api-plugin'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), apiPlugin()],
})
