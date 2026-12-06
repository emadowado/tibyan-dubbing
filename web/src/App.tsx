import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { Shell } from './app/Shell'

// One chunk per screen (prompt §5.1 routes).
const Home = lazy(() => import('./pages/Home'))
const Settings = lazy(() => import('./pages/Settings'))
const Offline = lazy(() => import('./pages/Offline'))
const NotFound = lazy(() => import('./pages/NotFound'))
const Lectures = lazy(() => import('./pages/Lectures'))
const Lecture = lazy(() => import('./pages/Lecture'))
const Schedule = lazy(() => import('./pages/Schedule'))
const Sheikhs = lazy(() => import('./pages/Sheikhs'))
const Sheikh = lazy(() => import('./pages/Sheikh'))
const Clip = lazy(() => import('./pages/Clip'))
const ZubdaPage = lazy(() => import('./pages/ZubdaPage'))
const Maajem = lazy(() => import('./pages/Maajem'))
const Dub = lazy(() => import('./pages/Dub'))
// Admin portal (M7): its own lazy chunk, separate from the visitor screens
const AdminApp = lazy(() => import('./admin/AdminApp'))
// Dev-only: the `false` branch is dropped from production builds, so the catalogue chunk is never emitted.
const Catalogue = import.meta.env.DEV ? lazy(() => import('./catalogue/Catalogue')) : null

export default function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Home />} />
        <Route path="lectures" element={<Lectures />} />
        <Route path="lecture/:id" element={<Lecture />} />
        <Route path="lecture/:id/zubda" element={<ZubdaPage />} />
        <Route path="clips/:id" element={<Clip />} />
        <Route path="schedule" element={<Schedule />} />
        <Route path="sheikhs" element={<Sheikhs />} />
        <Route path="sheikhs/:id" element={<Sheikh />} />
        <Route path="maajem" element={<Maajem />} />
        <Route path="watch" element={<Dub />} />
        <Route path="settings" element={<Settings />} />
        <Route path="offline" element={<Offline />} />
        <Route path="*" element={<NotFound />} />
      </Route>
      <Route path="admin/*" element={<Suspense fallback={null}><AdminApp /></Suspense>} />
      {Catalogue && <Route path="/__catalogue" element={<Suspense fallback={null}><Catalogue /></Suspense>} />}
    </Routes>
  )
}
