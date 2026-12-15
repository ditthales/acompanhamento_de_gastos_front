import type { RouteObject } from 'react-router';
import { Layout } from './Layout';
import { HomePage, NotFoundPage } from './pages';

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
