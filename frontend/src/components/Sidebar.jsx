import { NavLink } from 'react-router-dom'

const links = [
  ['Overview', '/'],
  ['Hotels', '/hotels'],
  ['Emission factors', '/factors'],
  ['Peer groups', '/peer-groups'],
  ['Audit logs', '/audit'],
]

export default function Sidebar() {
  return (
    <aside className="sidebar">
      <NavLink to="/" className="brand">
        <span className="brand-mark" aria-hidden="true">A</span>
        <span>Project Arrow<small>Admin portal</small></span>
      </NavLink>
      <nav aria-label="Admin navigation">
        {links.map(([name, path]) => (
          <NavLink key={path} to={path} end={path === '/'}>
            {name}
          </NavLink>
        ))}
      </nav>
    </aside>
  )
}
