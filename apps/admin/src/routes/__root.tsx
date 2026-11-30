import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Outlet } from '@tanstack/react-router'
import { AdminErrorPage } from '../components/AdminErrorPage.tsx'
import { NotFoundPanel } from '../components/RouteStatus.tsx'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Outlet,
  errorComponent: AdminErrorPage,
  notFoundComponent: NotFoundPanel,
})
