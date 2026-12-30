import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// 相対パスで出力し、GitHub Pages のどのリポジトリ名でも動くようにする
export default defineConfig({ base: "./", plugins: [react()], build: { chunkSizeWarningLimit: 900 } });
