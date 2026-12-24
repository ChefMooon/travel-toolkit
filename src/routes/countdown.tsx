import { createFileRoute, lazyRouteComponent } from '@tanstack/react-router';

const CountdownPage = lazyRouteComponent(() => import('@/features/countdown/CountdownPage'));

function CountdownRoute() {
  return <CountdownPage fromTrip={Route.useSearch().fromTrip} />;
}

export const Route = createFileRoute('/countdown')({
  validateSearch: (search: Record<string, unknown>): { fromTrip?: true } => ({ fromTrip: search.fromTrip === true || search.fromTrip === 'true' ? true : undefined }),
  component: CountdownRoute,
});
