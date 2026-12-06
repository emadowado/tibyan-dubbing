/// <reference types="vite/client" />

// hls.js ships one type file; the light build (no subtitles/alt-audio/EME, which we don't use) has the same API
declare module 'hls.js/light' {
  export { default } from 'hls.js'
}
