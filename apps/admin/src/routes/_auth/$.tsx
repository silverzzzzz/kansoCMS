import { createFileRoute } from '@tanstack/react-router'
import { NotFoundPanel } from '../../components/RouteStatus.tsx'

/** Unknown admin URLs: signed-in users see the panel inside the layout. */
export const Route = createFileRoute('/_auth/$')({
  component: () => <NotFoundPanel />,
})
