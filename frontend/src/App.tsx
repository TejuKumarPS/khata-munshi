import { MotionConfig } from 'motion/react'
import { useEffect } from 'react'
import { createHashRouter, Link, Navigate, Outlet, redirect, useLocation } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { gate } from './account/session'

function NotFound() {
  return (
    <main className="lost on-red">
      <h1>This page does not exist.</h1>
      <Link className="btn btn-white" to="/">
        Go to home
      </Link>
    </main>
  )
}

function Broken() {
  return (
    <main className="lost on-red" role="alert">
      <h1>This page could not open. Your saved entries are safe.</h1>
      <button type="button" className="btn btn-white" onClick={() => window.location.reload()}>
        Reload
      </button>
    </main>
  )
}

function Root() {
  const { pathname } = useLocation()
  useEffect(() => {
    if (!pathname.startsWith('/app')) window.scrollTo(0, 0)
  }, [pathname])
  return <Outlet />
}

// Hash URLs, because the app is uploaded to Amplify as a plain zip with no rewrite rules.
const router = createHashRouter([
  {
    element: <Root />,
    errorElement: <Broken />,
    hydrateFallbackElement: (
      <div className="lost" role="status" aria-label="Opening Khata Munshi">
        <img src="brand/logo-symbol-white.svg" width="84" height="60" alt="" />
      </div>
    ),
    children: [
      {
        lazy: async () => ({ Component: (await import('./site/Site')).Site }),
        children: [
          { index: true, lazy: async () => ({ Component: (await import('./site/Landing')).Landing }) },
          { path: 'about', lazy: async () => ({ Component: (await import('./site/About')).About }) },
          { path: 'contact', lazy: async () => ({ Component: (await import('./site/Contact')).Contact }) },
          { path: 'privacy', lazy: async () => ({ Component: (await import('./site/Legal')).Privacy }) },
          { path: 'terms', lazy: async () => ({ Component: (await import('./site/Legal')).Terms }) },
        ],
      },
      { path: 'login', lazy: async () => ({ Component: (await import('./account/Login')).Login }) },
      { path: 'register', lazy: async () => ({ Component: (await import('./account/Login')).Login }) },
      { path: 'setup', lazy: async () => ({ Component: (await import('./account/Setup')).Setup }) },
      {
        path: 'app',
        loader: () => {
          const to = gate()
          return to ? redirect(to) : null
        },
        lazy: async () => ({ Component: (await import('./app/Shell')).Shell }),
        children: [
          { index: true, element: <Navigate to="speak" replace /> },
          { path: 'speak', lazy: async () => ({ Component: (await import('./app/Speak')).Speak }) },
          {
            path: 'ledger',
            lazy: async () => ({ Component: (await import('./app/LedgerLayout')).LedgerLayout }),
            children: [
              { index: true, element: null },
              { path: ':id', lazy: async () => ({ Component: (await import('./app/Customer')).Customer }) },
            ],
          },
          { path: 'reminders', lazy: async () => ({ Component: (await import('./app/Reminders')).Reminders }) },
          { path: 'today', lazy: async () => ({ Component: (await import('./app/Today')).Today }) },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
])

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <RouterProvider router={router} />
    </MotionConfig>
  )
}
