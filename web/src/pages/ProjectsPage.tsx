import { Navigate } from 'react-router-dom'

/** Projects live under the combined Skills hub. */
export default function ProjectsPage() {
  return <Navigate to="/skills?tab=projects" replace />
}
